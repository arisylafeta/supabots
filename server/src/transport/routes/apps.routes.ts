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

const route = O.tagOp("Apps");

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
    if (written?.id) return c.json(mapApp(written as RawServer), status);
    return O.problem(c, 404, "That app hasn't been added.", "app_not_found");
  }

  return O.orgFactory
    .createApp()
    .get("/apps", route("listApps"), async (c) => {
      if (!appsSvc) return c.json({ apps: [], nextCursor: null }, 200);
      const plugins = await appsSvc.readPlugins(c.var.actor);
      return c.json(
        {
          apps: (plugins.servers as RawServer[]).map(mapApp),
          nextCursor: null,
        },
        200,
      );
    })
    .post("/apps", route("createApp", 201), async (c) => {
      const body = (await O.readJsonObject(c)) ?? {};
      if (body.from === "address") {
        if (!customSvc) return appsUnconfigured(c);
        const outcome = await customSvc.addServerByUrl(c.var.actor, {
          title: body.title,
          url: body.url,
          token: body.token,
        });
        return outcome.ok
          ? answerApp(
              c,
              outcome.data.server.id,
              201,
              outcome.data.server as Partial<RawServer>,
            )
          : outcomeError(c, outcome);
      }
      if (body.from !== "directory")
        return O.problem(
          c,
          400,
          "Add an app from the directory or by its address.",
          "invalid_request",
        );
      const refused = O.requireOrgAdmin(
        c,
        "Only an admin can add an app from the directory.",
      );
      if (refused) return refused;
      const rawEntryId =
        typeof body.directoryEntryId === "string"
          ? body.directoryEntryId.trim()
          : "";
      if (!rawEntryId)
        return O.problem(
          c,
          400,
          "A directory entry id is required.",
          "invalid_request",
        );
      if (!appsSvc) return appsUnconfigured(c);
      const plugins = await appsSvc.readPlugins(c.var.actor);
      const [target, entryId]: ["catalogue" | "directory", string] =
        rawEntryId.startsWith("catalogue:")
          ? ["catalogue", rawEntryId.slice(10).trim()]
          : rawEntryId.startsWith("directory:")
            ? ["directory", rawEntryId.slice(10).trim()]
            : rawEntryId.includes(":")
              ? ["catalogue", "__BAD_PREFIX__"]
              : [
                  plugins.catalogue.some((e) => e.key === rawEntryId)
                    ? "catalogue"
                    : "directory",
                  rawEntryId,
                ];
      if (entryId === "__BAD_PREFIX__")
        return O.problem(
          c,
          400,
          "Unknown directory entry prefix.",
          "invalid_request",
        );
      if (!entryId)
        return O.problem(
          c,
          400,
          "A directory entry id is required.",
          "invalid_request",
        );
      const outcome =
        target === "catalogue"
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
      if (!outcome.ok) return outcomeError(c, outcome);
      const written =
        "server" in outcome.data
          ? (outcome.data.server as Partial<RawServer>)
          : undefined;
      return answerApp(c, written?.id ?? entryId, 201, written);
    })
    .get("/apps/:appId", route("getApp"), async (c) => {
      const appId = c.req.param("appId");
      const plugins = appsSvc ? await appsSvc.readPlugins(c.var.actor) : null;
      const found = (plugins?.servers as RawServer[] | undefined)?.find(
        (s) => s.id === appId,
      );
      return found
        ? c.json(mapApp(found), 200)
        : O.problem(c, 404, "That app hasn't been added.", "app_not_found");
    })
    .put("/apps/:appId", route("replaceApp"), async (c) => {
      if (!customSvc) return appsUnconfigured(c);
      const appId = c.req.param("appId");
      const outcome = await customSvc.replaceCustomServer(
        c.var.actor,
        appId,
        (await O.readJsonObject(c)) ?? {},
      );
      return outcome.ok
        ? answerApp(c, appId, 200, outcome.data.server as Partial<RawServer>)
        : outcomeError(c, outcome);
    })
    .patch("/apps/:appId", route("updateApp"), async (c) => {
      const appId = c.req.param("appId");
      const body = (await O.readJsonObject(c)) ?? {};
      if (!("ownerGrants" in body)) return answerApp(c, appId, 200);
      if (!accessSvc) return appsUnconfigured(c);
      const outcome = await accessSvc.setOwnerGrants(
        c.var.actor,
        appId,
        body.ownerGrants,
      );
      return outcome.ok ? answerApp(c, appId, 200) : outcomeError(c, outcome);
    })
    .delete("/apps/:appId", route("deleteApp", 204), async (c) => {
      if (!appsSvc) return appsUnconfigured(c);
      const outcome = await appsSvc.removeServer(
        c.var.actor,
        c.req.param("appId"),
      );
      return outcome.ok ? c.body(null, 204) : outcomeError(c, outcome);
    })
    .post("/apps/:appId/refresh", route("refreshApp"), async (c) => {
      if (!appsSvc) return appsUnconfigured(c);
      const appId = c.req.param("appId");
      const outcome = await appsSvc.refreshServer(c.var.actor, appId);
      return outcome.ok ? answerApp(c, appId, 200) : outcomeError(c, outcome);
    })
    .put("/apps/:appId/account-mode", route("setAppAccountMode"), async (c) => {
      if (!appsSvc) return appsUnconfigured(c);
      const body = (await O.readJsonObject(c)) ?? {};
      const outcome = await appsSvc.switchAccountMode(
        c.var.actor,
        c.req.param("appId"),
        {
          mode: body.mode,
          approvals: body.approvals,
          validateOnly: body.validateOnly,
        },
      );
      if (!outcome.ok) return outcomeError(c, outcome);
      const data = outcome.data as
        | {
            changed: false;
            preview: {
              mode: "personal" | "shared";
              wouldRevoke: { holder: "person" | "deployment"; count: number };
              bots: { botId: string; exposure: unknown }[];
            };
          }
        | { changed: true; revoked: number };
      if ("preview" in data && data.preview) {
        return c.json(
          {
            mode: data.preview.mode,
            applied: false,
            accountsEnded: data.preview.wouldRevoke,
            bots: data.preview.bots.map((bot) => ({
              botId: bot.botId,
              approval: bot.exposure,
            })),
          },
          200,
        );
      }
      return c.json(
        {
          mode: body.mode,
          applied: true,
          accountsEnded: {
            holder: body.mode === "shared" ? "person" : "deployment",
            count: "revoked" in data ? data.revoked : 0,
          },
          bots: [],
        },
        200,
      );
    })
    .put(
      "/apps/:appId/oauth-client",
      route("setAppOAuthClient", 204),
      async (c) => {
        if (!appsSvc) return appsUnconfigured(c);
        const body = (await O.readJsonObject(c)) ?? {};
        const outcome = await appsSvc.registerOAuthClient(
          c.var.actor,
          c.req.param("appId"),
          { clientId: body.clientId, clientSecret: body.clientSecret },
        );
        return outcome.ok ? c.body(null, 204) : outcomeError(c, outcome);
      },
    )
    .get(
      "/apps/:appId/team-grants",
      route("getAppTeamGrants"),
      O.adminOnly("Only an admin can read an app's teams."),
      (c) => c.json({ teams: [] }, 200),
    )
    .put(
      "/apps/:appId/team-grants",
      route("replaceAppTeamGrants"),
      O.adminOnly("Only an admin can grant an app to teams."),
      replaceEmptyTeamGrants,
    );
}

export type AppsRoutes = ReturnType<typeof createAppsRoutes>;
