import {
  buildConnectionService,
  type ConnectionTransportDeps,
  isSharedHolder,
  mapActionAuthorizations,
  mapConnectStartPayload,
  mapDisconnectPayload,
  mapRecheckPayload,
  mapSharedConnection,
  type RawConnectionRow,
} from "../mappers/connections";
import * as O from "../org";

const route = O.tagOp("Connections");

/** Org-scoped Shared App Connections routes (7 chained routes). */
export function createSharedConnectionsRoutes(deps: ConnectionTransportDeps) {
  const svc = buildConnectionService(deps);

  async function run(
    c: O.OrgContext,
    fn: (s: NonNullable<typeof svc>, appId: string) => Promise<Response>,
    map?: (body: Record<string, unknown>) => unknown,
  ) {
    if (!svc)
      return O.unavail(
        c,
        "Apps aren't set up on this Supabots.",
        "apps_not_configured",
      );
    return O.forwardJson(c, await fn(svc, c.req.param("appId") ?? ""), map);
  }

  return O.orgFactory
    .createApp()
    .get(
      "/apps/:appId/shared-connection",
      route("getSharedConnection"),
      async (c) => {
        const appId = c.req.param("appId");
        const found = svc
          ? ((await svc.listAll(c.var.actor)) as RawConnectionRow[]).find(
              (r) => isSharedHolder(r) && r.serverId === appId,
            )
          : undefined;
        return c.json(mapSharedConnection(appId, found), 200);
      },
    )
    .post(
      "/apps/:appId/shared-connection/connect",
      route("connectSharedApp"),
      (c) =>
        run(
          c,
          async (s, id) => s.connect(c, id, await O.readJsonObject(c)),
          mapConnectStartPayload,
        ),
    )
    .post(
      "/apps/:appId/shared-connection/confirm",
      route("confirmSharedConnection"),
      (c) => run(c, (s, id) => s.confirm(c, id)),
    )
    .post(
      "/apps/:appId/shared-connection/recheck",
      route("recheckSharedConnection"),
      (c) => run(c, (s, id) => s.recheck(c, id), mapRecheckPayload),
    )
    .post(
      "/apps/:appId/shared-connection/disconnect",
      route("disconnectSharedApp"),
      (c) => run(c, (s, id) => s.disconnect(c, id), mapDisconnectPayload),
    )
    .get(
      "/apps/:appId/shared-connection/authorizations",
      route("getSharedConnectionAuthorizations"),
      (c) =>
        run(c, (s, id) => s.authorizations(c, id), mapActionAuthorizations),
    )
    .post(
      "/apps/:appId/shared-connection/authorize",
      route("authorizeSharedConnectionAction"),
      (c) =>
        run(c, async (s, id) => s.authorize(c, id, await O.readJsonObject(c))),
    );
}

export type SharedConnectionsRoutes = ReturnType<
  typeof createSharedConnectionsRoutes
>;
