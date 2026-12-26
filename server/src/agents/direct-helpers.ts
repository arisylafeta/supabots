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

function boundedText(
  value: unknown,
  maximumLength: number,
  error: string,
): string | { ok: false; error: string } {
  if (typeof value !== "string") return { ok: false, error };
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maximumLength
    ? trimmed
    : { ok: false, error };
}

export function parseAgentInput(
  input: unknown,
): { ok: true; value: CreateAgentInput } | { ok: false; error: string } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, error: "Agent input must be a JSON object." };
  }
  const obj = input as Record<string, unknown>;
  const name = boundedText(
    obj.name,
    80,
    "Name must be text between 1 and 80 characters.",
  );
  if (typeof name !== "string") return name;
  if (typeof obj.title !== "string" || obj.title.trim().length > 120) {
    return {
      ok: false,
      error: "Title must be text of 120 characters or fewer.",
    };
  }
  const roleDescription = boundedText(
    obj.roleDescription,
    1000,
    "What it does must be text between 1 and 1000 characters.",
  );
  if (typeof roleDescription !== "string") return roleDescription;
  const visibility =
    typeof obj.visibility === "string" ? obj.visibility.trim() : "";
  if (visibility !== "public" && visibility !== "private") {
    return { ok: false, error: "Visibility must be public or private." };
  }
  if (obj.isolated !== undefined && typeof obj.isolated !== "boolean") {
    return { ok: false, error: "Isolated must be true or false." };
  }
  let instructions: string | undefined;
  if (obj.instructions !== undefined) {
    const bounded = boundedText(
      obj.instructions,
      1000,
      "Instructions must be text between 1 and 1000 characters.",
    );
    if (typeof bounded !== "string") return bounded;
    instructions = bounded;
  }
  const voiceSettings = parseVoiceSettings(obj);
  if (!voiceSettings.ok) return voiceSettings;
  const imageSettings = parseBotImageSettings(obj);
  if (!imageSettings.ok) return imageSettings;
  const avatarDesign = parseBotAvatarDesignInput(obj.avatarDesign);
  if (!avatarDesign.ok) return avatarDesign;
  return {
    ok: true,
    value: {
      name,
      title: obj.title.trim(),
      roleDescription,
      visibility,
      ...(obj.isolated === undefined ? {} : { isolated: obj.isolated }),
      ...(instructions === undefined ? {} : { instructions }),
      ...voiceSettings.value,
      ...imageSettings.value,
      ...(avatarDesign.value === undefined
        ? {}
        : { avatarDesign: avatarDesign.value }),
    },
  };
}

export function parseAvatarUpdateInput(input: unknown):
  | {
      ok: true;
      value: { avatarDesign: BotAvatarDesign | null; onlyIfUnset: boolean };
    }
  | { ok: false; error: string } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, error: "Avatar update input must be a JSON object." };
  }
  const record = input as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key !== "avatarDesign" && key !== "onlyIfUnset") {
      return {
        ok: false,
        error: `Unknown field "${key}" in avatar update payload.`,
      };
    }
  }
  if (!("avatarDesign" in record) || record.avatarDesign === undefined) {
    return {
      ok: false,
      error: "avatarDesign is required (valid avatar design object or null).",
    };
  }
  const parsedDesign = parseBotAvatarDesignInput(record.avatarDesign);
  if (!parsedDesign.ok) return parsedDesign;
  if (
    record.onlyIfUnset !== undefined &&
    typeof record.onlyIfUnset !== "boolean"
  ) {
    return { ok: false, error: "onlyIfUnset must be true or false." };
  }
  return {
    ok: true,
    value: {
      avatarDesign: parsedDesign.value ?? null,
      onlyIfUnset: record.onlyIfUnset === true,
    },
  };
}

export function baseBotDto(actor: AgentActor, agent: AgentProfile) {
  return {
    id: agent.id,
    name: agent.name,
    title: agent.title,
    roleDescription: agent.roleDescription,
    avatarSeed: agent.avatarSeed,
    avatarDesign: agent.avatarDesign ?? null,
    visibility: agent.visibility,
    hidden: agent.hidden,
    pinned: agent.pinned,
    systemOwned: agent.systemOwned,
    endpoint: null,
    hasAuth: false,
    hasCallbackToken: false,
    isolated: agent.isolated,
    ...(agent.instructions ? { instructions: agent.instructions } : {}),
    framework: "Supabots",
    ...(agent.voiceInstructions
      ? { voiceInstructions: agent.voiceInstructions }
      : {}),
    ...(agent.voice ? { voice: agent.voice } : {}),
    ...(agent.imageProvider ? { imageProvider: agent.imageProvider } : {}),
    ...(agent.imageModel ? { imageModel: agent.imageModel } : {}),
    canManage: canManageAgent(actor, agent),
    mine: agent.ownerUserId === actor.id,
    assignedToMe: agent.assignedToMe ?? false,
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
  for (const agent of list) {
    if (!agent.isolated || !agent.ownerUserId) continue;
    if (owners.has(agent.ownerUserId)) continue;
    owners.set(agent.ownerUserId, await mayIsolate(agent.ownerUserId));
  }
  return list.map((agent) => ({
    ...baseBotDto(actor, agent),
    ...isolationState(
      agent,
      isolationAvailable,
      agent.ownerUserId ? (owners.get(agent.ownerUserId) ?? false) : false,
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
  if (error instanceof IsolationRefusedError) {
    return {
      status: 403,
      detail: error.message,
      ...(error.reason === "capability"
        ? { extra: { capability: "isolatedComputers" } }
        : {}),
    };
  }
  return null;
}

const NO_ISOLATION =
  "This Supabots can't give a Bot a computer of its own, so it runs on yours.";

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

  async function refuseIso(
    actor: AppVariables["actor"],
    reason: "capability" | "unowned" | "deployment",
    message: string,
    agentId: string | undefined,
    name: string,
  ): Promise<AgentOpOutcome<never>> {
    await recordBotAudit(auditStore, actor, "bot.isolation_refused", agentId, {
      reason,
      name,
      ...(agentId ? {} : { attempted: "create" }),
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

  async function saveWithIsolation<T>(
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
      const c = classifyAgentStoreError(error);
      if (c) return fail(c.status, c.detail, c.extra);
      throw error;
    }
  }

  const withId = <T>(id: string, fn: () => Promise<AgentOpOutcome<T>>) =>
    !id.trim() ? Promise.resolve(fail(400, "A Bot id is required.")) : wrap(fn);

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
        const agent = await store.get(actor, id);
        return agent
          ? { ok: true, data: await dto(actor, agent) }
          : fail(404, "Couldn't find that Bot.");
      }),

    create: (actor: AppVariables["actor"], rawBody: unknown) =>
      saveWithIsolation(actor, undefined, rawBody, async (v) => {
        const agent = await store.create(actor, {
          ...v,
          systemPrompt: v.roleDescription,
        });
        await recordBotAudit(auditStore, actor, "bot.created", agent.id, {
          name: v.name,
          visibility: v.visibility,
          ...(v.isolated ? { isolated: true } : {}),
        });
        return dto(actor, agent);
      }),

    update: (actor: AppVariables["actor"], id: string, rawBody: unknown) =>
      saveWithIsolation(actor, id, rawBody, async (v) => {
        const agent = await store.update(actor, id, v);
        await recordBotAudit(auditStore, actor, "bot.updated", agent.id, {
          name: v.name,
          visibility: v.visibility,
          ...(v.isolated === undefined ? {} : { isolated: v.isolated }),
        });
        const sharedApps =
          v.visibility === "public"
            ? await afterExposureChange(sharedUse, actor, agent.id)
            : undefined;
        return {
          bot: await dto(actor, agent),
          ...(sharedApps !== undefined ? { sharedApps } : {}),
        };
      }),

    updateAvatar: (
      actor: AppVariables["actor"],
      id: string,
      rawBody: unknown,
    ) =>
      withId(id, async () => {
        const parsed = parseAvatarUpdateInput(rawBody);
        if (!parsed.ok) return fail(400, parsed.error);
        const agent = await store.updateAvatarDesign(
          actor,
          id,
          parsed.value.avatarDesign,
          { onlyIfUnset: parsed.value.onlyIfUnset },
        );
        await recordBotAudit(auditStore, actor, "bot.updated", agent.id, {
          name: agent.name,
          visibility: agent.visibility,
          avatarUpdated: true,
        });
        return { ok: true, data: await dto(actor, agent) };
      }),

    duplicate: (actor: AppVariables["actor"], id: string) =>
      withId(id, async () => {
        const agent = await store.duplicate(actor, id);
        await recordBotAudit(auditStore, actor, "bot.duplicated", agent.id, {
          copiedFrom: id,
          ...(agent.isolated ? { isolated: true } : {}),
        });
        return { ok: true, data: await dto(actor, agent) };
      }),

    remove: (actor: AppVariables["actor"], id: string) =>
      withId(id, async () => {
        await store.softDelete(actor, id);
        await recordBotAudit(auditStore, actor, "bot.deleted", id);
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
        if (kind === "hidden") await store.setHidden(actor, id, value);
        else await store.setPinned(actor, id, value);
        const event =
          kind === "hidden"
            ? value
              ? "bot.hidden"
              : "bot.unhidden"
            : value
              ? "bot.pinned"
              : "bot.unpinned";
        await recordBotAudit(auditStore, actor, event, id);
        if (!returnBot) return { ok: true, data: null as BotDto | null };
        const agent = await store.get(actor, id);
        return agent
          ? { ok: true, data: await dto(actor, agent) }
          : fail(404, "Couldn't find that Bot.");
      }),
  };
}
