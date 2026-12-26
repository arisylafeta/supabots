import {
  buildConnectionService,
  type ConnectionTransportDeps,
  isSharedHolder,
  mapActionAuthorizations,
  mapConnectStartPayload,
  mapDisconnectPayload,
  mapPersonConnection,
  mapRecheckPayload,
  type RawConnectionRow,
} from "../mappers/connections";
import * as O from "../org";

const route = O.tagOp("Connections");

const NO_APPS = "Apps aren't set up on this Supabots.";

/** Org-scoped Personal App Connections routes (12 chained routes). */
export function createConnectionsRoutes(deps: ConnectionTransportDeps) {
  const svc = buildConnectionService(deps);

  async function run(
    c: O.OrgContext,
    fn: (s: NonNullable<typeof svc>, appId: string) => Promise<Response>,
    map?: (body: Record<string, unknown>) => unknown,
  ) {
    const refused = O.selfOnly(c);
    if (refused) return refused;
    if (!svc) return O.unavail(c, NO_APPS, "apps_not_configured");
    return O.forwardJson(c, await fn(svc, c.req.param("appId") ?? ""), map);
  }

  return O.orgFactory
    .createApp()
    .get(
      "/people/:personId/connections",
      route("listConnections"),
      async (c) => {
        const refused = O.selfOnly(c);
        if (refused) return refused;
        if (!svc) return c.json({ connections: [], nextCursor: null }, 200);
        const rows = (await svc.listAll(c.var.actor)) as RawConnectionRow[];
        return c.json(
          {
            connections: rows
              .filter((row) => !isSharedHolder(row))
              .map(mapPersonConnection),
            nextCursor: null,
          },
          200,
        );
      },
    )
    .get(
      "/people/:personId/connections/:appId",
      route("getConnection"),
      async (c) => {
        const refused = O.selfOnly(c);
        if (refused) return refused;
        const appId = c.req.param("appId");
        const rows = svc
          ? ((await svc.listAll(c.var.actor)) as RawConnectionRow[])
          : [];
        const found = rows.find(
          (r) => !isSharedHolder(r) && r.serverId === appId,
        );
        if (!found) {
          return O.problem(
            c,
            404,
            "Connection not found.",
            "connection_not_found",
          );
        }
        return c.json(mapPersonConnection(found), 200);
      },
    )
    .post(
      "/people/:personId/connections/:appId/connect",
      route("connectApp"),
      (c) =>
        run(
          c,
          async (s, id) =>
            s.connect(c, id, await O.readJsonObject(c), { allowAnother: true }),
          mapConnectStartPayload,
        ),
    )
    .post(
      "/people/:personId/connections/:appId/confirm",
      route("confirmConnection"),
      (c) => run(c, (s, id) => s.confirm(c, id)),
    )
    .post(
      "/people/:personId/connections/:appId/recheck",
      route("recheckConnection"),
      (c) => run(c, (s, id) => s.recheck(c, id), mapRecheckPayload),
    )
    .post(
      "/people/:personId/connections/:appId/disconnect",
      route("disconnectApp"),
      (c) => run(c, (s, id) => s.disconnect(c, id), mapDisconnectPayload),
    )
    .get(
      "/people/:personId/connections/:appId/disconnect-preview",
      route("getConnectionDisconnectPreview"),
      (c) =>
        run(
          c,
          (s, id) => s.disconnectPreview(c, id),
          (raw) => ({
            alsoEnds: Array.isArray(raw.alsoEnds)
              ? raw.alsoEnds
              : Array.isArray(raw.siblings)
                ? raw.siblings
                : [],
            uncheckedCount:
              typeof raw.uncheckedCount === "number"
                ? raw.uncheckedCount
                : typeof raw.unanswered === "number"
                  ? raw.unanswered
                  : 0,
          }),
        ),
    )
    .get(
      "/people/:personId/connections/:appId/authorizations",
      route("getConnectionAuthorizations"),
      (c) =>
        run(c, (s, id) => s.authorizations(c, id), mapActionAuthorizations),
    )
    .post(
      "/people/:personId/connections/:appId/authorize",
      route("authorizeConnectionAction"),
      (c) =>
        run(c, async (s, id) => s.authorize(c, id, await O.readJsonObject(c))),
    )
    .get(
      "/people/:personId/connections/:appId/accounts",
      route("listConnectedAccounts"),
      async (c) => {
        const refused = O.selfOnly(c);
        if (refused) return refused;
        if (!svc) return c.json({ accounts: [], nextCursor: null }, 200);
        return O.forwardJson(
          c,
          await svc.listAccounts(c, c.req.param("appId")),
          (raw) => ({
            accounts: Array.isArray(raw.accounts) ? raw.accounts : [],
            nextCursor: null,
          }),
        );
      },
    )
    .post(
      "/people/:personId/connections/:appId/accounts/:accountId/make-default",
      route("makeConnectedAccountDefault", 204),
      (c) =>
        run(c, (s, id) =>
          s.makeDefaultAccount(c, id, c.req.param("accountId") ?? ""),
        ),
    )
    .post(
      "/people/:personId/connections/:appId/accounts/:accountId/disconnect",
      route("disconnectConnectedAccount"),
      (c) =>
        run(
          c,
          (s, id) => s.disconnectAccount(c, id, c.req.param("accountId") ?? ""),
          (raw) => {
            const remaining =
              typeof raw.remaining === "number" ? raw.remaining : 0;
            return {
              remaining,
              connectionEnded:
                typeof raw.connectionEnded === "boolean"
                  ? raw.connectionEnded
                  : remaining === 0,
              revocationRequested:
                typeof raw.revocationRequested === "boolean"
                  ? raw.revocationRequested
                  : typeof raw.vendorRevocationRequested === "boolean"
                    ? raw.vendorRevocationRequested
                    : typeof raw.remaining === "number",
            };
          },
        ),
    );
}

export type ConnectionsRoutes = ReturnType<typeof createConnectionsRoutes>;
