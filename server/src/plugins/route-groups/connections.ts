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
  const service = createDirectPluginConnectionsService(ctx);

  routes.get("/connections", requireUser, async (context) =>
    context.json({
      connections: await service.listAll(context.var.actor),
      redirectUri: connect?.publicUrl
        ? redirectUriFor(connect.publicUrl)
        : null,
    }),
  );

  mountConnectRoute(ctx, helpers);

  routes.get("/servers/:id/grants", requireUser, (context) =>
    service.authorizations(context, context.req.param("id")),
  );
  routes.post("/servers/:id/connection/confirm", requireUser, (context) =>
    service.confirm(context, context.req.param("id")),
  );
  routes.post("/servers/:id/connection/recheck", requireUser, (context) =>
    service.recheck(context, context.req.param("id")),
  );
  routes.delete("/servers/:id/connection", requireUser, (context) =>
    service.disconnect(context, context.req.param("id")),
  );
  routes.get("/servers/:id/connection/siblings", requireUser, (context) =>
    service.disconnectPreview(context, context.req.param("id")),
  );

  mountConnectionAccountRoutes(ctx, helpers);

  routes.post("/servers/:id/authorize", requireUser, async (context) => {
    const body = (await context.req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    return service.authorize(context, context.req.param("id"), body);
  });

  routes.delete("/servers/:id/authorize", requireUser, async (context) => {
    const serverId = context.req.param("id");
    const actorId = context.var.actor.id;
    const attempt = await store.authorizationAttemptFor(actorId);
    if (attempt && attempt.serverId === serverId) {
      const cancelled = await store.discardAuthorizationAttempt({
        actorId,
        createdAt: attempt.createdAt,
      });
      if (cancelled) {
        await store.recordAuthorizationCancelled({ actorId, attempt });
      } else if (
        (await store.settledAuthorizationOutcome({
          actorId,
          createdAt: attempt.createdAt,
        })) === "completed"
      ) {
        return context.json(
          {
            error:
              "That authorization finished before it could be cancelled, so the account is connected. Disconnect it if you didn't mean to connect it.",
          },
          409,
        );
      }
      return context.json({ cancelled });
    }
    const resolved = await helpers.brokeredAccountFor(context, serverId);
    if (resolved.refusal) {
      return context.json(
        { error: resolved.refusal.error },
        resolved.refusal.status,
      );
    }
    return context.json({ cancelled: false });
  });

  mountVerifyRoute(ctx, helpers);
}
