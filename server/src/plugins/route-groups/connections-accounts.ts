import { createDirectPluginConnectionsService } from "../direct-connections";
import type { ConnectionRouteHelpers } from "./connections-shared";
import type { PluginRouteContext } from "./context";

/** Listing, setting default, and disconnecting brokered accounts — delegates to Layer 2 `direct-connections`. */
export function mountConnectionAccountRoutes(
  ctx: PluginRouteContext,
  _helpers?: ConnectionRouteHelpers,
) {
  const service = createDirectPluginConnectionsService(ctx);
  ctx.routes.get("/servers/:id/accounts", ctx.requireUser, (context) =>
    service.listAccounts(context, context.req.param("id")),
  );
  ctx.routes.post(
    "/servers/:id/accounts/:accountId/default",
    ctx.requireUser,
    (context) =>
      service.makeDefaultAccount(
        context,
        context.req.param("id"),
        context.req.param("accountId"),
      ),
  );
  ctx.routes.delete(
    "/servers/:id/accounts/:accountId",
    ctx.requireUser,
    (context) =>
      service.disconnectAccount(
        context,
        context.req.param("id"),
        context.req.param("accountId"),
      ),
  );
}
