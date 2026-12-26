import { createDirectPluginConnectAction } from "../direct-connections-connect";
import type { ConnectionRouteHelpers } from "./connections-shared";
import type { PluginRouteContext } from "./context";

/** Starting a person or shared connection for a server — delegates to Layer 2 `direct-connections-connect`. */
export function mountConnectRoute(
  ctx: PluginRouteContext,
  _helpers?: ConnectionRouteHelpers,
) {
  const connectServer = createDirectPluginConnectAction(ctx);
  ctx.routes.post("/servers/:id/connect", ctx.requireUser, async (context) => {
    const body = (await context.req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    return connectServer(context, context.req.param("id"), body, {
      allowAnother: Boolean(body?.another),
    });
  });
}
