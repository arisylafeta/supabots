import type { Context } from "hono";
import { type AppVariables, requireAdmin } from "../../auth/guards";
import { createDirectAppAccessService } from "../direct-app-access";
import { sendDirectOutcome } from "../direct-context";
import { MAX_PENDING_REQUESTS } from "./app-access-helpers";
import type { PluginRouteContext } from "./context";

export { MAX_PENDING_REQUESTS };

const jsonBody = <T>(c: Context) =>
  c.req.json().catch(() => null) as Promise<T | null>;
const replyRes = <T extends object>(
  c: Context,
  res: Response | T,
  ok = false,
) => (res instanceof Response ? res : c.json(ok ? { ok: true, ...res } : res));
const admin =
  <P extends string>(
    fn: (c: Context<{ Variables: AppVariables }, P>) => Promise<Response>,
  ) =>
  (c: Context<{ Variables: AppVariables }, P>) =>
    requireAdmin(c) ?? fn(c);

/** Per-bot app access, owner grants, and access-request workflow — delegates to `direct-app-access`. */
export function mountAppAccessRoutes(ctx: PluginRouteContext) {
  const { routes, store, requireUser } = ctx;
  const svc = createDirectAppAccessService(ctx);

  routes.get("/for/:agentId/apps", requireUser, async (c) =>
    sendDirectOutcome(
      c,
      await svc.listBotApps(c.var.actor, c.req.param("agentId")),
    ),
  );
  routes.get("/for/:agentId/apps/:app", requireUser, async (c) =>
    sendDirectOutcome(
      c,
      await svc.getBotApp(
        c.var.actor,
        c.req.param("agentId"),
        c.req.param("app"),
      ),
    ),
  );
  routes.post("/access-requests", requireUser, async (c) => {
    const b = await jsonBody<{ agentId?: unknown; app?: unknown }>(c);
    return svc.createAccessRequest(c, b?.agentId, b?.app);
  });
  routes.post(
    "/for/:agentId/apps/:app/approve",
    requireUser,
    admin((c) =>
      svc.approveBotAppDirect(c, c.req.param("agentId"), c.req.param("app")),
    ),
  );
  routes.post("/for/:agentId/apps/:app/give", requireUser, async (c) =>
    replyRes(
      c,
      await svc.giveApp(c, c.req.param("agentId"), c.req.param("app")),
      true,
    ),
  );
  routes.delete("/for/:agentId/apps/:app/give", requireUser, async (c) =>
    replyRes(
      c,
      await svc.takeBackApp(c, c.req.param("agentId"), c.req.param("app")),
      true,
    ),
  );
  routes.get("/giveable", requireUser, async (c) =>
    c.json({ apps: await svc.listGiveableApps(c.var.actor) }),
  );
  routes.put("/servers/:id/owner-grants", requireUser, async (c) => {
    const b = await jsonBody<{ ownerGrants?: unknown }>(c);
    return sendDirectOutcome(
      c,
      await svc.setOwnerGrants(c.var.actor, c.req.param("id"), b?.ownerGrants),
    );
  });
  routes.get("/access-requests/mine", requireUser, async (c) =>
    c.json({
      requests: await store.pendingAppAccessRequests({
        requestedBy: c.var.actor.id,
      }),
    }),
  );
  routes.delete("/access-requests/:id", requireUser, async (c) =>
    replyRes(c, await svc.cancelAccessRequest(c, c.req.param("id"))),
  );
  routes.get(
    "/access-requests",
    requireUser,
    admin(async (c) => {
      const all = await store.pendingAppAccessRequests({});
      const byApp: Record<string, number> = {};
      for (const req of all) byApp[req.appKey] = (byApp[req.appKey] ?? 0) + 1;
      const app = c.req.query("app")?.trim();
      return c.json({
        requests: app ? all.filter((req) => req.appKey === app) : all,
        counts: { total: all.length, byApp },
      });
    }),
  );
  routes.post(
    "/access-requests/:id/approve",
    requireUser,
    admin(async (c) => {
      const b = await jsonBody<{ actions?: unknown }>(c);
      return svc.approveAccessRequest(c, c.req.param("id"), b?.actions);
    }),
  );
  routes.post(
    "/access-requests/:id/dismiss",
    requireUser,
    admin(async (c) =>
      replyRes(c, await svc.dismissAccessRequest(c, c.req.param("id"))),
    ),
  );
}
