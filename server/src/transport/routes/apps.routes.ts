import { z } from "zod";
import { createDirectAppAccessService } from "../../plugins/direct-app-access";
import { createDirectPluginAppsService } from "../../plugins/direct-apps";
import { createDirectCustomAppsService } from "../../plugins/direct-apps-custom";
import {
  appsUnconfigured,
  buildDirectPluginDeps,
  mapApp,
  outcomeError,
  type PluginTransportDeps,
  type RawServer,
  TEAMS_UNAVAILABLE,
} from "../mappers/plugins";
import * as O from "../org";
import * as S from "../schemas";

const route = O.tagOp("Apps");
const A = "/apps/:appId";
const updateAppReq = z.object({
  ownerGrants: z.enum(["any", "admin"]).nullable().optional(),
});
const replaceAppReq = z.object({ title: S.so, url: S.so, token: S.so });
const accountModeReq = z.object({
  mode: z.enum(["personal", "shared"]),
  approvals: S.rec.optional(),
  validateOnly: S.bo,
});
const accountModeRes = z.object({
  mode: S.s,
  applied: S.b,
  accountsEnded: z.object({ holder: S.s, count: S.n }),
  bots: z.array(S.rec),
});
const oauthClientReq = z.object({ clientId: S.s.min(1), clientSecret: S.so });

export async function replaceEmptyTeamGrants(c: O.OrgContext) {
  const body = await O.readJsonObject(c);
  return Array.isArray(body?.teams) && body.teams.length === 0
    ? c.json({ teams: [] }, 200)
    : O.notAvailable(c, TEAMS_UNAVAILABLE, "teams_not_available");
}

/** Org-scoped Apps CRUD, refresh, account-mode, oauth-client & team-grants (11 chained routes). */
export function createAppsRoutes(deps: PluginTransportDeps) {
  const pluginDeps = buildDirectPluginDeps(deps);
  const appsSvc = pluginDeps ? createDirectPluginAppsService(pluginDeps) : null;
  const customSvc = pluginDeps
    ? createDirectCustomAppsService(pluginDeps)
    : null;
  const accessSvc = pluginDeps
    ? createDirectAppAccessService(pluginDeps)
    : null;

  async function answerApp(
    c: O.OrgContext,
    appId: string,
    status: 200 | 201,
    written?: Partial<RawServer> | null,
  ) {
    if (!appsSvc) return appsUnconfigured(c);
    const plugins = await appsSvc.readPlugins(c.var.actor);
    const found = (plugins.servers as RawServer[]).find((s) => s.id === appId);
    if (found) return c.json(mapApp(found), status);
    return written?.id
      ? c.json(mapApp(written as RawServer), status)
      : O.notFound(c, "That app hasn't been added.", "app_not_found");
  }

  return O.orgFactory
    .createApp()
    .get(
      "/apps",
      route.list("listApps", "apps", S.appSummarySchema),
      async (c) => {
        if (!appsSvc)
          return O.page(c, "apps", [] as ReturnType<typeof mapApp>[]);
        const plugins = await appsSvc.readPlugins(c.var.actor);
        return O.page(c, "apps", (plugins.servers as RawServer[]).map(mapApp));
      },
    )
    .post(
      "/apps",
      route("createApp", 201, S.createAppInputSchema, S.appSummarySchema),
      async (c) => {
        const body = (await O.readJsonObject(c)) ?? {};
        if (body.from === "address") {
          if (!customSvc) return appsUnconfigured(c);
          const out = await customSvc.addServerByUrl(c.var.actor, {
            title: body.title,
            url: body.url,
            token: body.token,
          });
          return out.ok
            ? answerApp(
                c,
                out.data.server.id,
                201,
                out.data.server as Partial<RawServer>,
              )
            : outcomeError(c, out);
        }
        if (body.from !== "directory")
          return O.badRequest(
            c,
            "Add an app from the directory or by its address.",
            "invalid_request",
          );
        const refused = O.requireOrgAdmin(
          c,
          "Only an admin can add an app from the directory.",
        );
        if (refused) return refused;
        const rawId =
          typeof body.directoryEntryId === "string"
            ? body.directoryEntryId.trim()
            : "";
        if (!rawId)
          return O.badRequest(
            c,
            "A directory entry id is required.",
            "invalid_request",
          );
        if (!appsSvc) return appsUnconfigured(c);
        const plugins = await appsSvc.readPlugins(c.var.actor);
        const isCat = rawId.startsWith("catalogue:");
        const isDir = rawId.startsWith("directory:");
        if (!isCat && !isDir && rawId.includes(":"))
          return O.badRequest(
            c,
            "Unknown directory entry prefix.",
            "invalid_request",
          );
        const entryId = isCat || isDir ? rawId.slice(10).trim() : rawId;
        if (!entryId)
          return O.badRequest(
            c,
            "A directory entry id is required.",
            "invalid_request",
          );
        const useCat =
          isCat || (!isDir && plugins.catalogue.some((e) => e.key === entryId));
        const out = useCat
          ? await appsSvc.addCatalogueServer(c.var.actor, {
              key: entryId,
              ...(body.instanceHost !== undefined
                ? { instanceHost: body.instanceHost }
                : {}),
              ...(body.credentialId !== undefined
                ? { credentialId: body.credentialId }
                : {}),
            })
          : await appsSvc.enableDirectoryServer(c.var.actor, entryId);
        if (!out.ok) return outcomeError(c, out);
        const written =
          "server" in out.data
            ? (out.data.server as Partial<RawServer>)
            : undefined;
        return answerApp(c, written?.id ?? entryId, 201, written);
      },
    )
    .get(A, route("getApp", S.appSummarySchema), async (c) => {
      const appId = c.req.param("appId");
      const plugins = appsSvc ? await appsSvc.readPlugins(c.var.actor) : null;
      const found = (plugins?.servers as RawServer[] | undefined)?.find(
        (s) => s.id === appId,
      );
      return found
        ? c.json(mapApp(found), 200)
        : O.notFound(c, "That app hasn't been added.", "app_not_found");
    })
    .put(
      A,
      route("replaceApp", replaceAppReq, S.appSummarySchema),
      async (c) => {
        if (!customSvc) return appsUnconfigured(c);
        const appId = c.req.param("appId");
        const out = await customSvc.replaceCustomServer(
          c.var.actor,
          appId,
          (await O.readJsonObject(c)) ?? {},
        );
        return out.ok
          ? answerApp(c, appId, 200, out.data.server as Partial<RawServer>)
          : outcomeError(c, out);
      },
    )
    .patch(
      A,
      route("updateApp", updateAppReq, S.appSummarySchema),
      async (c) => {
        const appId = c.req.param("appId");
        const body = (await O.readJsonObject(c)) ?? {};
        if (!("ownerGrants" in body)) return answerApp(c, appId, 200);
        if (!accessSvc) return appsUnconfigured(c);
        const out = await accessSvc.setOwnerGrants(
          c.var.actor,
          appId,
          body.ownerGrants,
        );
        return out.ok ? answerApp(c, appId, 200) : outcomeError(c, out);
      },
    )
    .delete(A, route("deleteApp", 204), async (c) => {
      if (!appsSvc) return appsUnconfigured(c);
      const out = await appsSvc.removeServer(c.var.actor, c.req.param("appId"));
      return out.ok ? c.body(null, 204) : outcomeError(c, out);
    })
    .post(
      `${A}/refresh`,
      route("refreshApp", S.appSummarySchema),
      async (c) => {
        if (!appsSvc) return appsUnconfigured(c);
        const appId = c.req.param("appId");
        const out = await appsSvc.refreshServer(c.var.actor, appId);
        return out.ok ? answerApp(c, appId, 200) : outcomeError(c, out);
      },
    )
    .put(
      `${A}/account-mode`,
      route("setAppAccountMode", accountModeReq, accountModeRes),
      async (c) => {
        if (!appsSvc) return appsUnconfigured(c);
        const body = (await O.readJsonObject(c)) ?? {};
        const out = await appsSvc.switchAccountMode(
          c.var.actor,
          c.req.param("appId"),
          {
            mode: body.mode,
            approvals: body.approvals,
            validateOnly: body.validateOnly,
          },
        );
        if (!out.ok) return outcomeError(c, out);
        const d = out.data as
          | {
              changed: false;
              preview: {
                mode: "personal" | "shared";
                wouldRevoke: { holder: "person" | "deployment"; count: number };
                bots: { botId: string; exposure: unknown }[];
              };
            }
          | { changed: true; revoked: number };
        return "preview" in d && d.preview
          ? c.json(
              {
                mode: d.preview.mode,
                applied: false,
                accountsEnded: d.preview.wouldRevoke,
                bots: d.preview.bots.map((b) => ({
                  botId: b.botId,
                  approval: b.exposure,
                })),
              },
              200,
            )
          : c.json(
              {
                mode: body.mode,
                applied: true,
                accountsEnded: {
                  holder: body.mode === "shared" ? "person" : "deployment",
                  count: "revoked" in d ? d.revoked : 0,
                },
                bots: [],
              },
              200,
            );
      },
    )
    .put(
      `${A}/oauth-client`,
      route("setAppOAuthClient", 204, oauthClientReq),
      async (c) => {
        if (!appsSvc) return appsUnconfigured(c);
        const body = (await O.readJsonObject(c)) ?? {};
        const out = await appsSvc.registerOAuthClient(
          c.var.actor,
          c.req.param("appId"),
          { clientId: body.clientId, clientSecret: body.clientSecret },
        );
        return out.ok ? c.body(null, 204) : outcomeError(c, out);
      },
    )
    .get(
      `${A}/team-grants`,
      route("getAppTeamGrants", S.teamsListSchema),
      O.adminOnly("Only an admin can read an app's teams."),
      (c) => c.json({ teams: [] as string[] }, 200),
    )
    .put(
      `${A}/team-grants`,
      route("replaceAppTeamGrants", S.teamsListSchema, S.teamsListSchema),
      O.adminOnly("Only an admin can grant an app to teams."),
      replaceEmptyTeamGrants,
    );
}

export type AppsRoutes = ReturnType<typeof createAppsRoutes>;
