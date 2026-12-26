import { createDirectAppAccessService } from "../../plugins/direct-app-access";
import { createSharedUseOps } from "../../plugins/shared-use-routes";
import {
  appsUnconfigured,
  buildDirectPluginDeps,
  forwardResponse,
  mapAccessRequest,
  mapApprovalAnswer,
  type PluginTransportDeps,
  type RawAccessRequest,
  sharedUnconfigured,
} from "../mappers/plugins";
import * as O from "../org";

const r1 = O.tagOp("App access requests");
const r2 = O.tagOp("Shared use");

/** Org-scoped App Access Requests & Shared-Use Requests routes (10 chained routes). */
export function createAppAccessRoutes(deps: PluginTransportDeps) {
  const pluginDeps = buildDirectPluginDeps(deps);
  const accessSvc = pluginDeps
    ? createDirectAppAccessService(pluginDeps)
    : null;
  const sharedUse = deps.coworker?.shared?.use;
  const ops = sharedUse ? createSharedUseOps(sharedUse, deps.auditStore) : null;

  async function decideSharedUse(
    c: O.OrgContext,
    decision: "approve" | "decline",
  ) {
    if (!ops) return sharedUnconfigured(c);
    const res = await ops.decide(
      c.var.actor.id,
      c.req.param("sharedUseRequestId") ?? "",
      decision,
    );
    return res.ok
      ? c.json(res.data, 200)
      : O.problem(c, res.status, res.detail);
  }

  return O.orgFactory
    .createApp()
    .get("/app-access-requests", r1("listAppAccessRequests"), async (c) => {
      if (!accessSvc)
        return c.json({ appAccessRequests: [], nextCursor: null }, 200);
      const rows = (await accessSvc.listAccessRequests(
        c.var.actor,
        c.req.query("appId"),
      )) as RawAccessRequest[];
      return c.json(
        { appAccessRequests: rows.map(mapAccessRequest), nextCursor: null },
        200,
      );
    })
    .post("/app-access-requests", r1("createAppAccessRequest"), async (c) => {
      if (!accessSvc) return appsUnconfigured(c);
      const body = (await O.readJsonObject(c)) ?? {};
      return forwardResponse<{ request: RawAccessRequest }>(
        c,
        await accessSvc.createAccessRequest(c, body.botId, body.appId),
        (d) => mapAccessRequest(d.request),
      );
    })
    .delete(
      "/app-access-requests/:appAccessRequestId",
      r1("deleteAppAccessRequest", 204),
      async (c) => {
        if (!accessSvc) return appsUnconfigured(c);
        const res = await accessSvc.cancelAccessRequest(
          c,
          c.req.param("appAccessRequestId"),
        );
        return res instanceof Response
          ? O.toProblemResponse(c, res)
          : c.body(null, 204);
      },
    )
    .post(
      "/app-access-requests/:appAccessRequestId/approve",
      r1("approveAppAccessRequest"),
      O.adminOnly("Only an admin can approve a request."),
      async (c) => {
        if (!accessSvc) return appsUnconfigured(c);
        const body = (await O.readJsonObject(c)) ?? {};
        return forwardResponse<{
          request: RawAccessRequest;
          enabled?: boolean;
          granted?: string[];
        }>(
          c,
          await accessSvc.approveAccessRequest(
            c,
            c.req.param("appAccessRequestId"),
            body.actions,
          ),
          mapApprovalAnswer,
        );
      },
    )
    .post(
      "/app-access-requests/:appAccessRequestId/dismiss",
      r1("dismissAppAccessRequest"),
      O.adminOnly("Only an admin can dismiss a request."),
      async (c) => {
        if (!accessSvc) return appsUnconfigured(c);
        const res = await accessSvc.dismissAccessRequest(
          c,
          c.req.param("appAccessRequestId"),
        );
        return res instanceof Response
          ? O.toProblemResponse(c, res)
          : c.json(mapAccessRequest(res.request as RawAccessRequest), 200);
      },
    )
    .get(
      "/shared-use-requests",
      r2("listSharedUseRequests"),
      O.adminOnly("Only an admin can read shared-use requests."),
      async (c) =>
        c.json(
          {
            sharedUseRequests: sharedUse
              ? await sharedUse.listRequests("pending")
              : [],
            nextCursor: null,
          },
          200,
        ),
    )
    .post("/shared-use-requests", r2("createSharedUseRequest"), async (c) => {
      if (!ops) return sharedUnconfigured(c);
      const res = await ops.file(c.var.actor, await O.readJsonObject(c));
      return res.ok
        ? c.json(res.data, 200)
        : O.problem(c, res.status, res.detail);
    })
    .post(
      "/shared-use-requests/:sharedUseRequestId/approve",
      r2("approveSharedUseRequest"),
      O.adminOnly("Only an admin can approve a shared-use request."),
      (c) => decideSharedUse(c, "approve"),
    )
    .post(
      "/shared-use-requests/:sharedUseRequestId/decline",
      r2("declineSharedUseRequest"),
      O.adminOnly("Only an admin can decline a shared-use request."),
      (c) => decideSharedUse(c, "decline"),
    )
    .get("/bots/:botId/shared-use", r2("getBotSharedUse"), async (c) => {
      if (!ops) return c.json({ apps: [], pending: [] }, 200);
      const res = await ops.forBot(c.var.actor, c.req.param("botId"));
      return res.ok
        ? c.json(res.data, 200)
        : O.problem(c, res.status, res.detail);
    });
}

export type AppAccessRoutes = ReturnType<typeof createAppAccessRoutes>;
