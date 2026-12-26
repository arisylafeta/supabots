import type { Hono, MiddlewareHandler } from "hono";
import type { AuditReader } from "../audit/events";
import { type AuditStore, recordAuditEvent } from "../audit/sink";
import type { AppVariables } from "../auth/guards";
import { requireAdmin } from "../auth/guards";
import { parseComputerKey } from "./computer-key";
import type { ComputerGateway } from "./gateway";
import { uncheckableRule } from "./policy";
import {
  dryRunAgainstHistory,
  REPLAYABLE_EVENT_TYPES,
  REPLAYABLE_TARGET_TYPES,
} from "./policy-dry-run";
import {
  type PolicyStore,
  parseActionPolicy,
  parsePolicyAuthoring,
  policyChange,
} from "./policy-store";
import {
  act,
  actionFailure,
  actorOf,
  errorBody,
  statusFor,
} from "./route-context";

export type AdminRouteDeps = {
  gateway: ComputerGateway;
  policyStore: PolicyStore;
  requireUser: MiddlewareHandler<{ Variables: AppVariables }>;
  auditReader?: AuditReader;
  auditStore?: AuditStore;
};

const fail = <S extends 400 | 500 | 501 | 503>(
  status: S,
  error: string,
  rule?: string,
) => ({
  ok: false as const,
  status,
  error,
  ...(rule !== undefined ? { rule } : {}),
});

export async function runFleetTargetAction(
  gateway: ComputerGateway,
  actor: ReturnType<typeof actorOf>,
  action: unknown,
  body: { computer?: unknown; botId?: unknown } | null,
) {
  const key = parseComputerKey(body?.computer);
  if (!key) return fail(400, "Say which computer: person:<id> or bot:<id>.");
  if (
    body?.botId !== undefined &&
    (typeof body.botId !== "string" ||
      !body.botId.trim() ||
      body.botId.length > 200)
  )
    return fail(400, "botId names one Bot.");
  const target = {
    key,
    ...(typeof body?.botId === "string" ? { botId: body.botId } : {}),
  };
  if (action === "stop")
    return { ok: true as const, data: await gateway.stopTarget(target, actor) };
  if (action === "reset")
    return {
      ok: true as const,
      data: await gateway.resetTarget(target, actor),
    };
  if (action === "update")
    return { ok: true as const, data: await gateway.updateTarget(key, actor) };
  return fail(400, "The action is stop, reset or update.");
}

export async function saveComputerPolicy(
  policyStore: PolicyStore,
  auditStore: AuditStore | undefined,
  actor: { id: string; email: string },
  body: Record<string, unknown> | null,
) {
  const parsed = parseActionPolicy(body);
  if (!parsed.ok) return fail(400, parsed.error);
  const authoring = parsePolicyAuthoring(body?.authoring);
  if (!authoring.ok) return fail(400, authoring.error);
  const before = policyStore.get();
  const broken = uncheckableRule(parsed.policy, before);
  if (broken) return fail(400, broken.error, broken.rule);
  try {
    await policyStore.set(parsed.policy, actor.email);
  } catch {
    return fail(
      503,
      "Couldn't save that rule. The previous boundary still applies.",
    );
  }
  const after = policyStore.get();
  if (auditStore) {
    try {
      await recordAuditEvent(auditStore, {
        eventType: "computer.policy_changed",
        targetType: "policy",
        actorUserId: actor.id,
        payload: policyChange(before, after, actor.email, authoring.authoring),
      });
    } catch (error) {
      console.error(
        JSON.stringify({
          type: "policy-change-unrecorded",
          error: String(error),
        }),
      );
      return fail(
        500,
        "The rule was saved, but Activity couldn't record the change. Save it again to record it.",
      );
    }
  }
  return { ok: true as const, policy: after };
}

export async function replayComputerPolicy(
  policyStore: PolicyStore,
  auditReader: AuditReader | undefined,
  rawPolicy: unknown,
  rawLimit: unknown,
) {
  if (!auditReader)
    return fail(
      501,
      "This deployment records no readable trail, so there is no history to test against.",
    );
  const parsed = parseActionPolicy(rawPolicy);
  if (!parsed.ok) return fail(400, parsed.error);
  const broken = uncheckableRule(parsed.policy, policyStore.get());
  if (broken) return fail(400, broken.error, broken.rule);
  let limit = 200;
  if (rawLimit !== undefined) {
    if (
      typeof rawLimit !== "number" ||
      !Number.isInteger(rawLimit) ||
      rawLimit < 1 ||
      rawLimit > 500
    )
      return fail(400, "limit must be a whole number between 1 and 500.");
    limit = rawLimit;
  }
  const { events } = await auditReader.list({
    limit,
    eventType: REPLAYABLE_EVENT_TYPES.join(","),
    targetType: REPLAYABLE_TARGET_TYPES.join(","),
  });
  return {
    ok: true as const,
    report: dryRunAgainstHistory(parsed.policy, events),
  };
}

/**
 * Registers fleet management, per-computer lifecycle, and action policy routes.
 */
export function registerAdminRoutes(
  routes: Hono<{ Variables: AppVariables }>,
  deps: AdminRouteDeps,
) {
  const { gateway, policyStore, requireUser, auditReader, auditStore } = deps;
  const listComputers = async (context: Parameters<typeof requireAdmin>[0]) => {
    const denied = requireAdmin(context);
    if (denied) return denied;
    try {
      return context.json(await gateway.computers());
    } catch (error) {
      return context.json(errorBody(error), statusFor(error));
    }
  };

  routes.get("/fleet", requireUser, listComputers);
  routes.get("/:botId/computers", listComputers);

  routes.post("/fleet", requireUser, async (context) => {
    const denied = requireAdmin(context);
    if (denied) return denied;
    const body = (await context.req.json().catch(() => null)) as {
      action?: unknown;
      computer?: unknown;
      botId?: unknown;
    } | null;
    try {
      const res = await runFleetTargetAction(
        gateway,
        actorOf(context.var.actor),
        body?.action,
        body,
      );
      return res.ok
        ? context.json(res.data)
        : context.json({ error: res.error }, res.status);
    } catch (error) {
      return actionFailure(context, error);
    }
  });

  routes.post("/:botId/computers/stop", (c) =>
    act(c, gateway.seatFor, (seat, actor) => gateway.stopComputer(seat, actor)),
  );
  routes.post("/:botId/computers/reset", (c) =>
    act(c, gateway.seatFor, (seat, actor) =>
      gateway.resetComputer(seat, actor),
    ),
  );
  routes.post("/:botId/computers/update", (c) =>
    act(c, gateway.seatFor, (seat, actor) =>
      gateway.updateComputer(seat, actor),
    ),
  );
  routes.get("/policy", requireUser, (c) => {
    const denied = requireAdmin(c);
    return denied ?? c.json({ policy: policyStore.get() });
  });
  routes.put("/policy", requireUser, async (context) => {
    const denied = requireAdmin(context);
    if (denied) return denied;
    const res = await saveComputerPolicy(
      policyStore,
      auditStore,
      context.var.actor,
      (await context.req.json().catch(() => null)) as Record<
        string,
        unknown
      > | null,
    );
    return res.ok
      ? context.json({ policy: res.policy })
      : context.json(
          { error: res.error, ...("rule" in res ? { rule: res.rule } : {}) },
          res.status,
        );
  });
  routes.post("/policy-dry-run", requireUser, async (context) => {
    const denied = requireAdmin(context);
    if (denied) return denied;
    const body = (await context.req.json().catch(() => null)) as {
      policy?: unknown;
      limit?: unknown;
    } | null;
    const res = await replayComputerPolicy(
      policyStore,
      auditReader,
      body?.policy,
      body?.limit,
    );
    return res.ok
      ? context.json({ report: res.report })
      : context.json(
          { error: res.error, ...("rule" in res ? { rule: res.rule } : {}) },
          res.status,
        );
  });
}
