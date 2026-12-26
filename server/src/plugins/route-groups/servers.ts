import { createDirectPluginAppsService } from "../direct-apps";
import { addressRefusalFor, serverIdFor } from "../direct-apps-custom";
import { sendDirectOutcome } from "../direct-context";
import type { PluginRouteContext } from "./context";
import { mountCustomServerRoutes } from "./servers-custom";

export { addressRefusalFor, serverIdFor };

/** Listing, adding, refreshing, switching account mode, and deleting MCP servers. */
export function mountServerRoutes(ctx: PluginRouteContext) {
  const { routes, requireUser } = ctx;
  const service = createDirectPluginAppsService(ctx);

  routes.get("/", requireUser, async (context) =>
    context.json(await service.readPlugins(context.var.actor)),
  );

  routes.post("/servers", requireUser, async (context) => {
    const body = (await context.req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const key = typeof body?.key === "string" ? body.key.trim() : "";
    if (!key) {
      return context.json({ error: "A catalogue key is required." }, 400);
    }
    return sendDirectOutcome(
      context,
      await service.addCatalogueServer(context.var.actor, {
        key,
        instanceHost: body?.instanceHost,
        credentialId: body?.credentialId,
      }),
    );
  });

  mountCustomServerRoutes(ctx);

  routes.post("/servers/:id/oauth-client", requireUser, async (context) => {
    const body = (await context.req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    return sendDirectOutcome(
      context,
      await service.registerOAuthClient(
        context.var.actor,
        context.req.param("id"),
        body ?? {},
      ),
      { ok: true },
    );
  });

  routes.delete("/servers/:id", requireUser, async (context) =>
    sendDirectOutcome(
      context,
      await service.removeServer(context.var.actor, context.req.param("id")),
      { ok: true },
    ),
  );

  routes.put("/servers/:id/account-mode", requireUser, async (context) => {
    const body = (await context.req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    return sendDirectOutcome(
      context,
      await service.switchAccountMode(
        context.var.actor,
        context.req.param("id"),
        body ?? {},
      ),
    );
  });

  routes.post("/servers/:id/refresh", requireUser, async (context) =>
    sendDirectOutcome(
      context,
      await service.refreshServer(context.var.actor, context.req.param("id")),
    ),
  );
}
