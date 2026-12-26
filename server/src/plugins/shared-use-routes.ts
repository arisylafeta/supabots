import { Hono, type MiddlewareHandler } from "hono";
import { type AuditStore, recordAuditEvent } from "../audit/sink";
import { type AppVariables, requireAdmin } from "../auth/guards";
import { covers, exposureOf } from "./shared-use";
import {
  SharedUseRequestDecidedError,
  type SharedUseStore,
} from "./shared-use-store";

export type SharedUseOutcome<T> =
  | { ok: true; data: T }
  | { ok: false; status: 400 | 403 | 409; detail: string };

const fail = (status: 400 | 403 | 409, detail: string) => ({
  ok: false as const,
  status,
  detail,
});

/** Layer 2 shared-use request operations shared by v1 and v2 routes. */
export function createSharedUseOps(store: SharedUseStore, audit?: AuditStore) {
  const ownerOrAdmin = async (actor: AppVariables["actor"], botId: string) =>
    actor.role === "admin" ||
    (await store.botFacts(botId)).ownerUserId === actor.id;

  return {
    async decide(
      actorId: string,
      id: string,
      decision: "approve" | "decline",
    ): Promise<
      SharedUseOutcome<Awaited<ReturnType<SharedUseStore["decide"]>>>
    > {
      try {
        const req = await store.decide({ id, by: actorId, decision });
        if (audit)
          await recordAuditEvent(audit, {
            eventType:
              decision === "approve"
                ? "shared_use.approved"
                : "shared_use.declined",
            targetType: "mcp_server",
            targetId: req.serverId,
            actorUserId: actorId,
            payload: {
              bot: req.botId,
              server: req.serverId,
              request: req.id,
              audience: req.proposed.audience,
              outsideInput: req.proposed.outsideInput,
            },
          });
        return { ok: true, data: req };
      } catch (error) {
        if (error instanceof SharedUseRequestDecidedError)
          return fail(409, error.message);
        throw error;
      }
    },

    async file(
      actor: AppVariables["actor"],
      body: Record<string, unknown> | null,
    ): Promise<SharedUseOutcome<{ id: string; created: boolean }>> {
      const botId = typeof body?.botId === "string" ? body.botId : "";
      const serverId = typeof body?.serverId === "string" ? body.serverId : "";
      const reason =
        body?.reason === "trigger" || body?.reason === "publish"
          ? body.reason
          : null;
      if (!botId || !serverId || !reason)
        return fail(400, "Name the Bot, the app and why.");
      if (!(await ownerOrAdmin(actor, botId)))
        return fail(403, "Only the Bot's owner can ask.");
      if (
        !(await store.sharedAppsHeldBy(botId)).some(
          (a) => a.serverId === serverId,
        )
      )
        return fail(400, "That Bot does not use that shared app.");
      const filed = await store.fileRequest({
        botId,
        serverId,
        reason,
        requestedBy: actor.id,
        proposed: exposureOf(await store.botFacts(botId)),
      });
      if (filed.created && audit)
        await recordAuditEvent(audit, {
          eventType: "shared_use.requested",
          targetType: "mcp_server",
          targetId: serverId,
          actorUserId: actor.id,
          payload: { bot: botId, server: serverId, reason, request: filed.id },
        });
      return {
        ok: true,
        data: { id: filed.id, created: Boolean(filed.created) },
      };
    },

    async forBot(actor: AppVariables["actor"], botId: string) {
      if (!(await ownerOrAdmin(actor, botId)))
        return fail(403, "Only the Bot's owner can see this.");
      const needed = exposureOf(await store.botFacts(botId));
      const apps = await Promise.all(
        (await store.sharedAppsHeldBy(botId)).map(async (app) => {
          const approval = await store.approvalFor(botId, app.serverId);
          return {
            ...app,
            approval,
            needed,
            covered: covers(approval, needed),
          };
        }),
      );
      return {
        ok: true as const,
        data: { apps, pending: await store.pendingFor(botId) },
      };
    },
  };
}

export function createSharedUseRoutes(
  store: SharedUseStore,
  requireUser: MiddlewareHandler<{ Variables: AppVariables }>,
  audit: AuditStore,
) {
  const routes = new Hono<{ Variables: AppVariables }>();
  const ops = createSharedUseOps(store, audit);
  const reply = <T>(
    c: Parameters<typeof requireAdmin>[0],
    res: SharedUseOutcome<T>,
    wrap?: (d: T) => unknown,
  ) =>
    res.ok
      ? c.json(wrap ? wrap(res.data) : res.data)
      : c.json({ error: res.detail }, res.status);
  routes.use("*", requireUser);

  routes.get(
    "/",
    async (c) =>
      requireAdmin(c) ??
      c.json({ requests: await store.listRequests("pending") }),
  );
  for (const decision of ["approve", "decline"] as const)
    routes.post(`/:id/${decision}`, async (c) => {
      const denied = requireAdmin(c);
      return (
        denied ??
        reply(
          c,
          await ops.decide(c.var.actor.id, c.req.param("id"), decision),
          (request) => ({ request }),
        )
      );
    });
  routes.post("/", async (c) =>
    reply(
      c,
      await ops.file(
        c.var.actor,
        (await c.req.json().catch(() => null)) as Record<
          string,
          unknown
        > | null,
      ),
    ),
  );
  routes.get("/bot/:botId", async (c) =>
    reply(c, await ops.forBot(c.var.actor, c.req.param("botId"))),
  );
  return routes;
}
