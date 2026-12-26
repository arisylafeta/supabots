import {
  type BotAvatarDesign,
  parseBotAvatarDesignInput,
} from "@openbot/shared/bot-avatar-design";
import type { AuditEventType } from "../audit/events";
import { type AuditStore, recordAuditEvent } from "../audit/sink";
import type { AppVariables } from "../auth/types";
import { afterExposureChange } from "../plugins/exposure-change";
import type { SharedUseStore } from "../plugins/shared-use-store";
import { parseBotImageSettings } from "./image-settings";
import { isolationState, mayIsolate } from "./isolation";
import { canManageAgent } from "./profile-policy";
import {
  AgentAssignedError,
  AgentNotFoundError,
  AgentNotManageableError,
  type AgentProfileStore,
  IsolationRefusedError,
  ProtectedAgentError,
} from "./profile-store";
import type {
  AgentActor,
  AgentProfile,
  CreateAgentInput,
} from "./profile-types";
import { parseVoiceSettings } from "./voice-settings";

const DEV_ACTOR_EMAIL = "dev@openbot.local";
const NO_ISOLATION =
  "This Supabots can't give a Bot a computer of its own, so it runs on yours.";
const isRec = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const err = (error: string) => ({ ok: false as const, error });

function boundedText(v: unknown, max: number, error: string) {
  if (typeof v !== "string") return err(error);
  const t = v.trim();
  return t.length > 0 && t.length <= max ? t : err(error);
}

export function parseAgentInput(
  input: unknown,
): { ok: true; value: CreateAgentInput } | { ok: false; error: string } {
  if (!isRec(input)) return err("Agent input must be a JSON object.");
  const name = boundedText(
    input.name,
    80,
    "Name must be text between 1 and 80 characters.",
  );
  if (typeof name !== "string") return name;
  if (typeof input.title !== "string" || input.title.trim().length > 120)
    return err("Title must be text of 120 characters or fewer.");
  const roleDescription = boundedText(
    input.roleDescription,
    1000,
    "What it does must be text between 1 and 1000 characters.",
  );
  if (typeof roleDescription !== "string") return roleDescription;
  const vis =
    typeof input.visibility === "string" ? input.visibility.trim() : "";
  if (vis !== "public" && vis !== "private")
    return err("Visibility must be public or private.");
  if (input.isolated !== undefined && typeof input.isolated !== "boolean")
    return err("Isolated must be true or false.");
  let instructions: string | undefined;
  if (input.instructions !== undefined) {
    const b = boundedText(
      input.instructions,
      1000,
      "Instructions must be text between 1 and 1000 characters.",
    );
    if (typeof b !== "string") return b;
    instructions = b;
  }
  const voice = parseVoiceSettings(input);
  if (!voice.ok) return voice;
  const image = parseBotImageSettings(input);
  if (!image.ok) return image;
  const avatar = parseBotAvatarDesignInput(input.avatarDesign);
  if (!avatar.ok) return avatar;
  return {
    ok: true,
    value: {
      name,
      title: input.title.trim(),
      roleDescription,
      visibility: vis,
      ...(input.isolated !== undefined ? { isolated: input.isolated } : {}),
      ...(instructions !== undefined ? { instructions } : {}),
      ...voice.value,
      ...image.value,
      ...(avatar.value !== undefined ? { avatarDesign: avatar.value } : {}),
    },
  };
}

export function parseAvatarUpdateInput(input: unknown):
  | {
      ok: true;
      value: { avatarDesign: BotAvatarDesign | null; onlyIfUnset: boolean };
    }
  | { ok: false; error: string } {
  if (!isRec(input)) return err("Avatar update input must be a JSON object.");
  for (const key of Object.keys(input))
    if (key !== "avatarDesign" && key !== "onlyIfUnset")
      return err(`Unknown field "${key}" in avatar update payload.`);
  if (!("avatarDesign" in input) || input.avatarDesign === undefined)
    return err(
      "avatarDesign is required (valid avatar design object or null).",
    );
  const parsed = parseBotAvatarDesignInput(input.avatarDesign);
  if (!parsed.ok) return parsed;
  if (input.onlyIfUnset !== undefined && typeof input.onlyIfUnset !== "boolean")
    return err("onlyIfUnset must be true or false.");
  return {
    ok: true,
    value: {
      avatarDesign: parsed.value ?? null,
      onlyIfUnset: input.onlyIfUnset === true,
    },
  };
}

export function baseBotDto(actor: AgentActor, a: AgentProfile) {
  return {
    id: a.id,
    name: a.name,
    title: a.title,
    roleDescription: a.roleDescription,
    avatarSeed: a.avatarSeed,
    avatarDesign: a.avatarDesign ?? null,
    visibility: a.visibility,
    hidden: a.hidden,
    pinned: a.pinned,
    systemOwned: a.systemOwned,
    endpoint: null,
    hasAuth: false,
    hasCallbackToken: false,
    isolated: a.isolated,
    ...(a.instructions ? { instructions: a.instructions } : {}),
    framework: "Supabots",
    ...(a.voiceInstructions ? { voiceInstructions: a.voiceInstructions } : {}),
    ...(a.voice ? { voice: a.voice } : {}),
    ...(a.imageProvider ? { imageProvider: a.imageProvider } : {}),
    ...(a.imageModel ? { imageModel: a.imageModel } : {}),
    canManage: canManageAgent(actor, a),
    mine: a.ownerUserId === actor.id,
    assignedToMe: a.assignedToMe ?? false,
    builtIn: true,
    runsOnOpenBotModel: true,
    keyFromOpenBot: false,
  };
}

export async function buildBotDtos(
  actor: AgentActor,
  list: readonly AgentProfile[],
  isolationAvailable: boolean,
) {
  const owners = new Map<string, boolean>();
  for (const a of list)
    if (a.isolated && a.ownerUserId && !owners.has(a.ownerUserId))
      owners.set(a.ownerUserId, await mayIsolate(a.ownerUserId));
  return list.map((a) => ({
    ...baseBotDto(actor, a),
    ...isolationState(
      a,
      isolationAvailable,
      a.ownerUserId ? (owners.get(a.ownerUserId) ?? false) : false,
    ),
  }));
}

export async function recordBotAudit(
  auditStore: AuditStore | undefined,
  actor: AppVariables["actor"],
  eventType: Extract<AuditEventType, `bot.${string}`>,
  agentId: string | undefined,
  payload: Record<string, unknown> = {},
): Promise<void> {
  if (!auditStore) return;
  try {
    await recordAuditEvent(auditStore, {
      eventType,
      targetType: "agent",
      ...(agentId ? { targetId: agentId } : {}),
      ...(actor?.id && actor.email !== DEV_ACTOR_EMAIL
        ? { actorUserId: actor.id }
        : {}),
      payload: {
        bot: agentId ?? null,
        actor: actor?.email ?? "unknown",
        ...payload,
      },
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        type: "bot-audit-write-failed",
        eventType,
        agentId,
        error: String(error),
      }),
    );
  }
}

export function classifyAgentStoreError(error: unknown): {
  status: 403 | 404 | 409;
  detail: string;
  extra?: Record<string, unknown>;
} | null {
  if (error instanceof AgentNotFoundError)
    return { status: 404, detail: "Couldn't find that Bot." };
  if (error instanceof AgentNotManageableError)
    return { status: 403, detail: "You can't manage this Bot." };
  if (error instanceof ProtectedAgentError)
    return {
      status: 403,
      detail: "This Bot is built in and can't be changed.",
    };
  if (error instanceof AgentAssignedError)
    return { status: 409, detail: error.message };
  if (error instanceof IsolationRefusedError)
    return {
      status: 403,
      detail: error.message,
      ...(error.reason === "capability"
        ? { extra: { capability: "isolatedComputers" } }
        : {}),
    };
  return null;
}

export type BotDto = Awaited<ReturnType<typeof buildBotDtos>>[number];
export type AgentOpOutcome<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409;
      detail: string;
      extra?: Record<string, unknown>;
    };

/** Canonical Layer 2 Bot CRUD/visibility/avatar operations shared by v1 and v2 routes. */
export function createAgentOps(deps: {
  store: AgentProfileStore;
  isolationAvailable: boolean;
  auditStore?: AuditStore;
  sharedUse?: SharedUseStore;
}) {
  const { store, isolationAvailable, auditStore, sharedUse } = deps;
  const dto = async (actor: AgentActor, agent: AgentProfile) =>
    (await buildBotDtos(actor, [agent], isolationAvailable))[0];
  const fail = (
    status: 400 | 403 | 404 | 409,
    detail: string,
    extra?: Record<string, unknown>,
  ): AgentOpOutcome<never> => ({
    ok: false,
    status,
    detail,
    ...(extra ? { extra } : {}),
  });
  const audit = (
    actor: AppVariables["actor"],
    ev: Extract<AuditEventType, `bot.${string}`>,
    id?: string,
    payload?: Record<string, unknown>,
  ) => recordBotAudit(auditStore, actor, ev, id, payload);

  async function refuseIso(
    actor: AppVariables["actor"],
    reason: "capability" | "unowned" | "deployment",
    message: string,
    id: string | undefined,
    name: string,
  ): Promise<AgentOpOutcome<never>> {
    await audit(actor, "bot.isolation_refused", id, {
      reason,
      name,
      ...(id ? {} : { attempted: "create" }),
    });
    return fail(
      reason === "deployment" ? 400 : 403,
      message,
      reason === "capability" ? { capability: "isolatedComputers" } : undefined,
    );
  }

  async function wrap<T>(
    fn: () => Promise<AgentOpOutcome<T>>,
  ): Promise<AgentOpOutcome<T>> {
    try {
      return await fn();
    } catch (error) {
      const c = classifyAgentStoreError(error);
      if (c) return fail(c.status, c.detail, c.extra);
      throw error;
    }
  }

  const withId = <T>(id: string, fn: () => Promise<AgentOpOutcome<T>>) =>
    !id.trim() ? Promise.resolve(fail(400, "A Bot id is required.")) : wrap(fn);

  async function save<T>(
    actor: AppVariables["actor"],
    id: string | undefined,
    rawBody: unknown,
    run: (v: CreateAgentInput) => Promise<T>,
  ): Promise<AgentOpOutcome<T>> {
    const parsed = parseAgentInput(rawBody);
    if (!parsed.ok) return fail(400, parsed.error);
    if (parsed.value.isolated === true && !isolationAvailable)
      return refuseIso(
        actor,
        "deployment",
        NO_ISOLATION,
        id,
        parsed.value.name,
      );
    return wrap(async () => {
      try {
        return { ok: true, data: await run(parsed.value) };
      } catch (error) {
        if (error instanceof IsolationRefusedError)
          return refuseIso(
            actor,
            error.reason,
            error.message,
            id,
            parsed.value.name,
          );
        throw error;
      }
    });
  }

  return {
    list: (actor: AppVariables["actor"], hidden: boolean) =>
      wrap(async () => ({
        ok: true,
        data: await buildBotDtos(
          actor,
          await store.list(actor, hidden),
          isolationAvailable,
        ),
      })),

    get: (actor: AppVariables["actor"], id: string) =>
      withId(id, async () => {
        const a = await store.get(actor, id);
        return a
          ? { ok: true, data: await dto(actor, a) }
          : fail(404, "Couldn't find that Bot.");
      }),

    create: (actor: AppVariables["actor"], rawBody: unknown) =>
      save(actor, undefined, rawBody, async (v) => {
        const a = await store.create(actor, {
          ...v,
          systemPrompt: v.roleDescription,
        });
        await audit(actor, "bot.created", a.id, {
          name: v.name,
          visibility: v.visibility,
          ...(v.isolated ? { isolated: true } : {}),
        });
        return dto(actor, a);
      }),

    update: (actor: AppVariables["actor"], id: string, rawBody: unknown) =>
      save(actor, id, rawBody, async (v) => {
        const a = await store.update(actor, id, v);
        await audit(actor, "bot.updated", a.id, {
          name: v.name,
          visibility: v.visibility,
          ...(v.isolated !== undefined ? { isolated: v.isolated } : {}),
        });
        const sharedApps =
          v.visibility === "public"
            ? await afterExposureChange(sharedUse, actor, a.id)
            : undefined;
        return {
          bot: await dto(actor, a),
          ...(sharedApps !== undefined ? { sharedApps } : {}),
        };
      }),

    updateAvatar: (
      actor: AppVariables["actor"],
      id: string,
      rawBody: unknown,
    ) =>
      withId(id, async () => {
        const p = parseAvatarUpdateInput(rawBody);
        if (!p.ok) return fail(400, p.error);
        const a = await store.updateAvatarDesign(
          actor,
          id,
          p.value.avatarDesign,
          { onlyIfUnset: p.value.onlyIfUnset },
        );
        await audit(actor, "bot.updated", a.id, {
          name: a.name,
          visibility: a.visibility,
          avatarUpdated: true,
        });
        return { ok: true, data: await dto(actor, a) };
      }),

    duplicate: (actor: AppVariables["actor"], id: string) =>
      withId(id, async () => {
        const a = await store.duplicate(actor, id);
        await audit(actor, "bot.duplicated", a.id, {
          copiedFrom: id,
          ...(a.isolated ? { isolated: true } : {}),
        });
        return { ok: true, data: await dto(actor, a) };
      }),

    remove: (actor: AppVariables["actor"], id: string) =>
      withId(id, async () => {
        await store.softDelete(actor, id);
        await audit(actor, "bot.deleted", id);
        return { ok: true, data: null };
      }),

    toggleFlag: (
      actor: AppVariables["actor"],
      id: string,
      kind: "hidden" | "pinned",
      value: boolean,
      returnBot: boolean,
    ) =>
      wrap(async () => {
        await (kind === "hidden"
          ? store.setHidden(actor, id, value)
          : store.setPinned(actor, id, value));
        const ev =
          kind === "hidden"
            ? value
              ? "bot.hidden"
              : "bot.unhidden"
            : value
              ? "bot.pinned"
              : "bot.unpinned";
        await audit(actor, ev, id);
        if (!returnBot) return { ok: true, data: null as BotDto | null };
        const a = await store.get(actor, id);
        return a
          ? { ok: true, data: await dto(actor, a) }
          : fail(404, "Couldn't find that Bot.");
      }),
  };
}
