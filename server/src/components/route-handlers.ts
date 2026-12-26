import type { Context } from "hono";
import type { BotAccessCheck } from "../agents/profile-policy";
import { type AuditInitiator, DEPLOYMENT_INITIATOR } from "../audit/events";
import { type AuditStore, recordAuditEvent } from "../audit/sink";
import type { AppVariables } from "../auth/guards";
import { currentEdition } from "../edition";
import { dataFunction, functionRefusal } from "./functions";
import {
  COMPONENT_DATA_FUNCTIONS,
  HEADLESS_COMPONENTS,
} from "./headless-schemas";
import type { CatalogueEntry, ComponentStore } from "./store-types";

const DEV_ACTOR_EMAIL = "dev@openbot.local";
export const PERSONAL_GRANTED_BY = "openbot:personal-defaults";

export type ComponentRouteContext = Context<{ Variables: AppVariables }>;
export type ComponentAuditFn = (
  context: { var: AppVariables },
  eventType: Parameters<typeof recordAuditEvent>[1]["eventType"],
  targetId: string,
  payload: Record<string, unknown>,
  initiator?: AuditInitiator,
) => Promise<void>;

export const isObjectRecord = (
  value: unknown,
): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  isObjectRecord(value) && Object.getPrototypeOf(value) === Object.prototype;

export async function readJsonBody(
  context: ComponentRouteContext,
): Promise<Record<string, unknown> | null> {
  const raw: unknown = await context.req.json().catch(() => null);
  return isObjectRecord(raw) ? raw : null;
}

export function createComponentAuditor(
  auditStore: AuditStore | undefined,
): ComponentAuditFn {
  return async (context, eventType, targetId, payload, initiator) => {
    if (!auditStore) return;
    const actor = context.var.actor;
    await recordAuditEvent(auditStore, {
      eventType,
      targetType: "component",
      targetId,
      ...(initiator ? { initiator } : {}),
      ...(actor?.id && actor.email !== DEV_ACTOR_EMAIL
        ? { actorUserId: actor.id }
        : {}),
      payload: { actor: actor?.email ?? "unknown", ...payload },
    });
  };
}

const nonBlank = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

function parseCatalogueEntries(
  entries: unknown[],
): { ok: true; valid: CatalogueEntry[] } | { ok: false; error: string } {
  const valid: CatalogueEntry[] = [];
  for (const [index, entry] of entries.entries()) {
    const error = `Component at index ${index} needs a name, a title, a kind and a description.`;
    if (!isObjectRecord(entry)) return { ok: false, error };
    const name = nonBlank(entry.name);
    const title = nonBlank(entry.title);
    const kind = nonBlank(entry.kind);
    const description = nonBlank(entry.description);
    if (!name || !title || !kind || !description) return { ok: false, error };
    valid.push({ name, title, kind, description });
  }
  return { ok: true, valid };
}

export async function handlePutCatalogue(
  context: ComponentRouteContext,
  deps: { store: ComponentStore; audit: ComponentAuditFn },
) {
  const { store, audit } = deps;
  const body = await readJsonBody(context);
  const entries = Array.isArray(body?.components) ? body.components : null;
  if (!entries)
    return context.json({ error: "A list of components is required." }, 400);
  const parsed = parseCatalogueEntries(entries);
  if (!parsed.ok) return context.json({ error: parsed.error }, 400);

  const { added } = await store.syncCatalogue(parsed.valid);
  for (const name of added) {
    await audit(
      context,
      "component.published",
      name,
      { note: "First seen in a build, published and available to every Bot." },
      DEPLOYMENT_INITIATOR,
    );
  }
  const refreshed = await store.followBuild(
    HEADLESS_COMPONENTS.map(({ name, title, buildDescription }) => ({
      name,
      title,
      description: buildDescription,
    })),
  );
  for (const name of refreshed) {
    await audit(
      context,
      "component.description_updated",
      name,
      {
        note: "Its description follows this version of Supabots. Nobody had edited it here.",
      },
      DEPLOYMENT_INITIATOR,
    );
  }
  if (currentEdition() === "personal") {
    for (const { name } of parsed.valid) {
      const given = await store.grantFunctions(
        name,
        COMPONENT_DATA_FUNCTIONS.get(name) ?? [],
        PERSONAL_GRANTED_BY,
      );
      if (given.length > 0) {
        await audit(
          context,
          "component.function_granted",
          name,
          {
            functions: given,
            note: "Given by Supabots Personal, where everything it reads is yours.",
          },
          DEPLOYMENT_INITIATOR,
        );
      }
    }
  }
  return context.json({ added });
}

type DecisionDeps = {
  store: ComponentStore;
  audit: ComponentAuditFn;
  canUseBot: BotAccessCheck;
};

/** Layer 2 component decision check shared by v1 and v2 routes. */
export async function checkComponentDecision(
  context: { var: AppVariables },
  name: string,
  agentId: string | null,
  rawFunctions: unknown,
  { store, audit, canUseBot }: DecisionDeps,
): Promise<
  | { ok: false; status: 400 | 404; error: string }
  | { ok: true; allowed: boolean; reason: string | null }
> {
  if (!agentId)
    return { ok: false, status: 400, error: "The Bot is required." };
  if (!(await canUseBot(context.var.actor, agentId)))
    return { ok: false, status: 404, error: "There is no such Bot." };
  if (
    rawFunctions !== undefined &&
    (!Array.isArray(rawFunctions) || rawFunctions.some((e) => !nonBlank(e)))
  ) {
    return {
      ok: false,
      status: 400,
      error: "Functions must be a list of function names.",
    };
  }
  const functions = Array.isArray(rawFunctions)
    ? rawFunctions.filter((e): e is string => typeof e === "string")
    : [];
  const decision = await store.decide(name, agentId);
  if (!decision.allowed) {
    await audit(context, "component.refused", name, {
      bot: agentId,
      reason: decision.reason,
    });
    return { ok: true, allowed: false, reason: decision.reason };
  }
  for (const fnName of functions) {
    if (await store.mayCall(name, fnName)) continue;
    const reason = functionRefusal(name, fnName);
    await audit(context, "component.function_refused", name, {
      bot: agentId,
      function: fnName,
      reason,
    });
    return { ok: true, allowed: false, reason };
  }
  return { ok: true, allowed: true, reason: null };
}

/** Layer 2 component data-function execution shared by v1 and v2 routes. */
export async function executeComponentCall(
  context: { var: AppVariables },
  name: string,
  input: { agentId: string; functionName: string; rawArgs: unknown },
  { store, audit, canUseBot }: DecisionDeps,
): Promise<
  | { ok: false; status: 400 | 404 | 502; error: string; failedCall?: boolean }
  | { ok: true; allowed: true; data: unknown }
  | { ok: true; allowed: false; reason: string }
> {
  const { agentId, functionName, rawArgs } = input;
  if (!functionName || !agentId)
    return {
      ok: false,
      status: 400,
      error: "The function and the Bot are both required.",
    };
  if (rawArgs !== undefined && !isPlainObject(rawArgs))
    return {
      ok: false,
      status: 400,
      error: "Function arguments must be an object.",
    };
  if (!(await canUseBot(context.var.actor, agentId)))
    return { ok: false, status: 404, error: "There is no such Bot." };

  const refuse = async (reason: string) => {
    await audit(context, "component.function_refused", name, {
      bot: agentId,
      function: functionName,
      reason,
    });
    return { ok: true as const, allowed: false as const, reason };
  };

  const decision = await store.decide(name, agentId);
  if (!decision.allowed) return refuse(decision.reason);
  const fn = dataFunction(functionName);
  if (!fn)
    return refuse(
      `There is no data function called ${functionName} in this deployment.`,
    );
  if (!(await store.mayCall(name, functionName)))
    return refuse(functionRefusal(name, functionName));

  try {
    const data = await store.callFunction(functionName, rawArgs ?? {});
    await audit(context, "component.function_called", name, {
      bot: agentId,
      function: functionName,
      reads: fn.reads,
    });
    return { ok: true, allowed: true, data };
  } catch (error) {
    await audit(context, "component.function_failed", name, {
      bot: agentId,
      function: functionName,
      failure: error instanceof Error ? error.message : "The read failed.",
    });
    return {
      ok: false,
      status: 502,
      error: "That data could not be read.",
      failedCall: true,
    };
  }
}

export async function handlePostDecision(
  context: ComponentRouteContext,
  name: string,
  deps: DecisionDeps,
) {
  const body = await readJsonBody(context);
  const res = await checkComponentDecision(
    context,
    name,
    nonBlank(body?.agentId),
    body?.functions,
    deps,
  );
  if (!res.ok) return context.json({ error: res.error }, res.status);
  return context.json(
    res.allowed
      ? { allowed: true }
      : { allowed: false, reason: res.reason ?? "" },
  );
}

export async function handlePostCall(
  context: ComponentRouteContext,
  name: string,
  deps: DecisionDeps,
) {
  const body = await readJsonBody(context);
  const res = await executeComponentCall(
    context,
    name,
    {
      agentId: typeof body?.agentId === "string" ? body.agentId : "",
      functionName: typeof body?.function === "string" ? body.function : "",
      rawArgs: body?.args,
    },
    deps,
  );
  if (!res.ok) {
    return context.json(
      res.failedCall
        ? { allowed: true, error: res.error }
        : { error: res.error },
      res.status,
    );
  }
  return context.json(
    res.allowed
      ? { allowed: true, data: res.data }
      : { allowed: false, reason: res.reason },
  );
}
