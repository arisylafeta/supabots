import { requireAdmin } from "../../auth/guards";
import { createDirectAppAccessService } from "../direct-app-access";
import { sendDirectOutcome } from "../direct-context";
import { MAX_PENDING_REQUESTS } from "./app-access-helpers";
import type { PluginRouteContext } from "./context";

export { MAX_PENDING_REQUESTS };

/** Per-bot app access, owner grants, and access-request workflow — delegates to `direct-app-access`. */
export function mountAppAccessRoutes(ctx: PluginRouteContext) {
  const { routes, store, requireUser } = ctx;
  const service = createDirectAppAccessService(ctx);

  routes.get("/for/:agentId/apps", requireUser, async (context) =>
    sendDirectOutcome(
      context,
      await service.listBotApps(
        context.var.actor,
        context.req.param("agentId"),
      ),
    ),
  );

  routes.get("/for/:agentId/apps/:app", requireUser, async (context) =>
    sendDirectOutcome(
      context,
      await service.getBotApp(
        context.var.actor,
        context.req.param("agentId"),
        context.req.param("app"),
      ),
    ),
  );

  routes.post("/access-requests", requireUser, async (context) => {
    const body = (await context.req.json().catch(() => null)) as {
      agentId?: unknown;
      app?: unknown;
    } | null;
    return service.createAccessRequest(context, body?.agentId, body?.app);
  });

  routes.post(
    "/for/:agentId/apps/:app/approve",
    requireUser,
    async (context) => {
      const forbidden = requireAdmin(context);
      if (forbidden) return forbidden;
      return service.approveBotAppDirect(
        context,
        context.req.param("agentId"),
        context.req.param("app"),
      );
    },
  );

  routes.post("/for/:agentId/apps/:app/give", requireUser, async (context) => {
    const res = await service.giveApp(
      context,
      context.req.param("agentId"),
      context.req.param("app"),
    );
    return res instanceof Response ? res : context.json({ ok: true, ...res });
  });

  routes.delete(
    "/for/:agentId/apps/:app/give",
    requireUser,
    async (context) => {
      const res = await service.takeBackApp(
        context,
        context.req.param("agentId"),
        context.req.param("app"),
      );
      return res instanceof Response ? res : context.json({ ok: true, ...res });
    },
  );

  routes.get("/giveable", requireUser, async (context) =>
    context.json({ apps: await service.listGiveableApps(context.var.actor) }),
  );

  routes.put("/servers/:id/owner-grants", requireUser, async (context) => {
    const body = (await context.req.json().catch(() => null)) as {
      ownerGrants?: unknown;
    } | null;
    return sendDirectOutcome(
      context,
      await service.setOwnerGrants(
        context.var.actor,
        context.req.param("id"),
        body?.ownerGrants,
      ),
    );
  });

  routes.get("/access-requests/mine", requireUser, async (context) =>
    context.json({
      requests: await store.pendingAppAccessRequests({
        requestedBy: context.var.actor.id,
      }),
    }),
  );

  routes.delete("/access-requests/:id", requireUser, async (context) => {
    const res = await service.cancelAccessRequest(
      context,
      context.req.param("id"),
    );
    return res instanceof Response ? res : context.json(res);
  });

  routes.get("/access-requests", requireUser, async (context) => {
    const forbidden = requireAdmin(context);
    if (forbidden) return forbidden;
    const all = await store.pendingAppAccessRequests({});
    const byApp: Record<string, number> = {};
    for (const request of all) {
      byApp[request.appKey] = (byApp[request.appKey] ?? 0) + 1;
    }
    const app = context.req.query("app")?.trim();
    return context.json({
      requests: app ? all.filter((request) => request.appKey === app) : all,
      counts: { total: all.length, byApp },
    });
  });

  routes.post("/access-requests/:id/approve", requireUser, async (context) => {
    const forbidden = requireAdmin(context);
    if (forbidden) return forbidden;
    const body = (await context.req.json().catch(() => null)) as {
      actions?: unknown;
    } | null;
    return service.approveAccessRequest(
      context,
      context.req.param("id"),
      body?.actions,
    );
  });

  routes.post("/access-requests/:id/dismiss", requireUser, async (context) => {
    const forbidden = requireAdmin(context);
    if (forbidden) return forbidden;
    const res = await service.dismissAccessRequest(
      context,
      context.req.param("id"),
    );
    return res instanceof Response ? res : context.json(res);
  });
}
