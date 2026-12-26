import { createDirectPluginConnectionsService } from "../direct-connections";
import { redirectUriFor } from "../oauth";
import { mountConnectionAccountRoutes } from "./connections-accounts";
import { mountConnectRoute } from "./connections-connect";
import { createConnectionRouteHelpers } from "./connections-shared";
import { mountVerifyRoute } from "./connections-verify";
import type { PluginRouteContext } from "./context";

/** Per-person & shared connection routes — delegates to Layer 2 `direct-connections`. */
export function mountConnectionRoutes(ctx: PluginRouteContext) {
  const { routes, store, requireUser, connect } = ctx;
  const helpers = createConnectionRouteHelpers(ctx);
  const svc = createDirectPluginConnectionsService(ctx);

  routes.get("/connections", requireUser, async (c) =>
    c.json({
      connections: await svc.listAll(c.var.actor),
      redirectUri: connect?.publicUrl
        ? redirectUriFor(connect.publicUrl)
        : null,
    }),
  );

  mountConnectRoute(ctx, helpers);

  routes.get("/servers/:id/grants", requireUser, (c) =>
    svc.authorizations(c, c.req.param("id")),
  );
  routes.post("/servers/:id/connection/confirm", requireUser, (c) =>
    svc.confirm(c, c.req.param("id")),
  );
  routes.post("/servers/:id/connection/recheck", requireUser, (c) =>
    svc.recheck(c, c.req.param("id")),
  );
  routes.delete("/servers/:id/connection", requireUser, (c) =>
    svc.disconnect(c, c.req.param("id")),
  );
  routes.get("/servers/:id/connection/siblings", requireUser, (c) =>
    svc.disconnectPreview(c, c.req.param("id")),
  );

  mountConnectionAccountRoutes(ctx, helpers);

  routes.post("/servers/:id/authorize", requireUser, async (c) =>
    svc.authorize(
      c,
      c.req.param("id"),
      (await c.req.json().catch(() => null)) as Record<string, unknown> | null,
    ),
  );

  routes.delete("/servers/:id/authorize", requireUser, async (c) => {
    const serverId = c.req.param("id");
    const actorId = c.var.actor.id;
    const attempt = await store.authorizationAttemptFor(actorId);
    if (attempt?.serverId === serverId) {
      const ref = { actorId, createdAt: attempt.createdAt };
      const cancelled = await store.discardAuthorizationAttempt(ref);
      if (cancelled)
        await store.recordAuthorizationCancelled({ actorId, attempt });
      else if ((await store.settledAuthorizationOutcome(ref)) === "completed") {
        return c.json(
          {
            error:
              "That authorization finished before it could be cancelled, so the account is connected. Disconnect it if you didn't mean to connect it.",
          },
          409,
        );
      }
      return c.json({ cancelled });
    }
    const { refusal } = await helpers.brokeredAccountFor(c, serverId);
    return refusal
      ? c.json({ error: refusal.error }, refusal.status)
      : c.json({ cancelled: false });
  });

  mountVerifyRoute(ctx, helpers);
}
