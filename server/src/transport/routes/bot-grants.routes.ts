import { createDirectAppAccessService } from "../../plugins/direct-app-access";
import { createDirectPluginGrantsService } from "../../plugins/direct-grants";
import {
  appsUnconfigured,
  buildDirectPluginDeps,
  forwardResponse,
  mapApprovalAnswer,
  mapBotApp,
  mapGrants,
  outcomeError,
  type PluginTransportDeps,
  parseGrantId,
  type RawAccessRequest,
  type RawAppAccess,
  type RawGranted,
} from "../mappers/plugins";
import * as O from "../org";

const route = O.tagOp("Bot grants");

const GRANT_TRANSLATE_GONE =
  "Natural-language app grant translation has been retired (410 Gone). Configure app tool grants explicitly.";
const BAD_GRANT_ID =
  "A grant is action:<app id>:<action name>, skill:<slug> or bot:<Bot id>.";

/** Org-scoped Bot Grants & Bot Apps routes (11 chained routes). */
export function createBotGrantsRoutes(deps: PluginTransportDeps) {
  const pluginDeps = buildDirectPluginDeps(deps);
  const grantsSvc = pluginDeps
    ? createDirectPluginGrantsService(pluginDeps)
    : null;
  const accessSvc = pluginDeps
    ? createDirectAppAccessService(pluginDeps)
    : null;

  const retiredGrantDraft =
    (msg: string) => async (c: Parameters<typeof O.readJsonObject>[0]) => {
      const body = (await O.readJsonObject(c)) ?? {};
      if (typeof body.appId !== "string" || !body.appId) {
        return O.problem(c, 400, msg, { code: "invalid_request" });
      }
      const denied = O.requireOrgAdmin(c);
      return denied ?? O.problem(c, 410, GRANT_TRANSLATE_GONE);
    };

  return O.orgFactory
    .createApp()
    .get("/bots/:botId/grants", route("listBotGrants"), async (c) => {
      if (!grantsSvc) return c.json({ grants: [], nextCursor: null }, 200);
      const kind = c.req.query("kind");
      const out = await grantsSvc.listForBot(c.var.actor, c.req.param("botId"));
      if (!out.ok) return outcomeError(c, out);
      return c.json(
        {
          grants: mapGrants(out.data as RawGranted).filter(
            (g) => !kind || g.kind === kind,
          ),
          nextCursor: null,
        },
        200,
      );
    })
    .post(
      "/bots/:botId/grants/batch-update",
      route("batchUpdateBotGrants"),
      async (c) => {
        const body = (await O.readJsonObject(c)) ?? {};
        const appId = typeof body.appId === "string" ? body.appId : "";
        if (!appId)
          return O.problem(c, 400, "Name the app whose actions change.", {
            code: "invalid_request",
          });
        if (!grantsSvc) return appsUnconfigured(c);
        const { appId: _a, ...rest } = body;
        const out = await grantsSvc.batchUpdate(
          c.var.actor,
          c.req.param("botId"),
          appId,
          rest,
        );
        return out.ok ? c.json(out.data, 200) : outcomeError(c, out);
      },
    )
    .post(
      "/bots/:botId/grants/translate",
      route("translateBotGrants"),
      retiredGrantDraft("Name the app to describe."),
    )
    .post(
      "/bots/:botId/grants/replay",
      route("replayBotGrants"),
      retiredGrantDraft("Name the app to replay."),
    )
    .put(
      "/bots/:botId/grants/:grantId",
      route("replaceBotGrant"),
      async (c) => {
        const [botId, grantId] = [c.req.param("botId"), c.req.param("grantId")];
        const parsed = parseGrantId(grantId);
        if (!parsed)
          return O.problem(c, 400, BAD_GRANT_ID, { code: "invalid_grant" });
        if (!grantsSvc) return appsUnconfigured(c);
        const body = (await O.readJsonObject(c)) ?? {};
        const out = await grantsSvc.grantOne(c.var.actor, {
          kind: parsed.kind,
          ref: parsed.ref,
          agentId: botId,
          ...(body.approval !== undefined ? { approval: body.approval } : {}),
        });
        if (!out.ok) return outcomeError(c, out);
        const listed = await grantsSvc.listForBot(c.var.actor, botId);
        const found = listed.ok
          ? mapGrants(listed.data as RawGranted).find((g) => g.id === grantId)
          : undefined;
        return c.json(
          found ?? {
            id: grantId,
            kind: parsed.v2Kind,
            ref: parsed.ref,
            action: null,
            skill: null,
          },
          200,
        );
      },
    )
    .delete(
      "/bots/:botId/grants/:grantId",
      route("deleteBotGrant", 204),
      async (c) => {
        const parsed = parseGrantId(c.req.param("grantId"));
        if (!parsed)
          return O.problem(c, 400, BAD_GRANT_ID, { code: "invalid_grant" });
        if (!grantsSvc) return appsUnconfigured(c);
        const out = await grantsSvc.revokeOne(c.var.actor, {
          kind: parsed.kind,
          ref: parsed.ref,
          agentId: c.req.param("botId"),
        });
        return out.ok ? c.body(null, 204) : outcomeError(c, out);
      },
    )
    .get("/bots/:botId/apps", route("listBotApps"), async (c) => {
      if (!accessSvc) return c.json({ apps: [], nextCursor: null }, 200);
      const out = await accessSvc.listBotApps(
        c.var.actor,
        c.req.param("botId"),
      );
      return out.ok
        ? c.json(
            {
              apps: (out.data.apps as RawAppAccess[]).map(mapBotApp),
              nextCursor: null,
            },
            200,
          )
        : outcomeError(c, out);
    })
    .get("/bots/:botId/apps/:appId", route("getBotApp"), async (c) => {
      if (!accessSvc)
        return O.problem(c, 404, "That app hasn't been added.", {
          code: "app_not_found",
        });
      const out = await accessSvc.getBotApp(
        c.var.actor,
        c.req.param("botId"),
        c.req.param("appId"),
      );
      return out.ok
        ? c.json(mapBotApp(out.data.app as RawAppAccess), 200)
        : outcomeError(c, out);
    })
    .post("/bots/:botId/apps/:appId/give", route("giveBotApp"), async (c) => {
      if (!accessSvc) return appsUnconfigured(c);
      const res = await accessSvc.giveApp(
        c,
        c.req.param("botId"),
        c.req.param("appId"),
      );
      return res instanceof Response
        ? O.toProblemResponse(c, res)
        : c.json({ given: res.granted }, 200);
    })
    .post(
      "/bots/:botId/apps/:appId/take-back",
      route("takeBackBotApp"),
      async (c) => {
        if (!accessSvc) return appsUnconfigured(c);
        const res = await accessSvc.takeBackApp(
          c,
          c.req.param("botId"),
          c.req.param("appId"),
        );
        return res instanceof Response
          ? O.toProblemResponse(c, res)
          : c.json({ takenBack: res.revoked }, 200);
      },
    )
    .post(
      "/bots/:botId/apps/:appId/approve",
      route("approveBotApp"),
      O.adminOnly("Only an admin can approve an app for a Bot."),
      async (c) => {
        if (!accessSvc) return appsUnconfigured(c);
        return forwardResponse<{
          request: RawAccessRequest;
          enabled?: boolean;
          granted?: string[];
        }>(
          c,
          await accessSvc.approveBotAppDirect(
            c,
            c.req.param("botId"),
            c.req.param("appId"),
          ),
          mapApprovalAnswer,
        );
      },
    );
}

export type BotGrantsRoutes = ReturnType<typeof createBotGrantsRoutes>;
