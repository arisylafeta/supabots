import {
  addressRefusalFor,
  createDirectCustomAppsService,
  serverIdFor,
} from "../direct-apps-custom";
import { sendDirectOutcome } from "../direct-context";
import type { PluginRouteContext } from "./context";

export { addressRefusalFor, serverIdFor };

/** Adding and replacing custom MCP servers — delegates to Layer 2 `direct-apps-custom`. */
export function mountCustomServerRoutes(ctx: PluginRouteContext) {
  const service = createDirectCustomAppsService(ctx);

  ctx.routes.post("/servers/by-url", ctx.requireUser, async (context) => {
    const body = (await context.req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    return sendDirectOutcome(
      context,
      await service.addServerByUrl(context.var.actor, body ?? {}),
    );
  });

  ctx.routes.post("/servers/custom", ctx.requireUser, async (context) => {
    const body = (await context.req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const appId = typeof body?.id === "string" ? body.id : "";
    return sendDirectOutcome(
      context,
      await service.replaceCustomServer(context.var.actor, appId, body ?? {}),
    );
  });
}
