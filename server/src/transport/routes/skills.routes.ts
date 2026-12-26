import { z } from "zod";
import { createDirectAppAccessService } from "../../plugins/direct-app-access";
import { createDirectPluginAppsService } from "../../plugins/direct-apps";
import { createDirectPluginSkillsService } from "../../plugins/direct-skills";
import {
  appsUnconfigured,
  brokeredToolkit,
  buildDirectPluginDeps,
  mapSkill,
  outcomeError,
  type PluginTransportDeps,
  type RawSkill,
} from "../mappers/plugins";
import * as O from "../org";
import * as S from "../schemas";
import { replaceEmptyTeamGrants } from "./apps.routes";

const r1 = O.tagOp("Skills");
const r2 = O.tagOp("Apps");

/** Org-scoped Skills, App Directory, App Setup, Shortened Tool Names & Giveable Apps (10 chained routes). */
export function createSkillsRoutes(deps: PluginTransportDeps) {
  const pluginDeps = buildDirectPluginDeps(deps);
  const appsSvc = pluginDeps ? createDirectPluginAppsService(pluginDeps) : null;
  const skillsSvc = pluginDeps
    ? createDirectPluginSkillsService(pluginDeps)
    : null;
  const accessSvc = pluginDeps
    ? createDirectAppAccessService(pluginDeps)
    : null;

  return O.orgFactory
    .createApp()
    .get(
      "/skills",
      r1.list("listSkills", "skills", S.skillSchema),
      async (c) => {
        if (!appsSvc)
          return O.page(c, "skills", [] as ReturnType<typeof mapSkill>[]);
        const plugins = await appsSvc.readPlugins(c.var.actor);
        return O.page(
          c,
          "skills",
          (plugins.skills as RawSkill[]).map((s) => mapSkill(s, c)),
        );
      },
    )
    .get("/skills/:skillId", r1("getSkill", S.skillSchema), async (c) => {
      const slug = c.req.param("skillId");
      const plugins = appsSvc ? await appsSvc.readPlugins(c.var.actor) : null;
      const found = (plugins?.skills as RawSkill[] | undefined)?.find(
        (s) => s.slug === slug,
      );
      return found
        ? c.json(mapSkill(found, c), 200)
        : O.problem(
            c,
            404,
            `There's no skill called ${slug}.`,
            "skill_not_found",
          );
    })
    .put(
      "/skills/:skillId",
      r1("replaceSkill", S.replaceSkillInputSchema, S.skillSchema),
      async (c) => {
        if (!skillsSvc) return appsUnconfigured(c);
        const slug = c.req.param("skillId");
        const body = (await O.readJsonObject(c)) ?? {};
        const outcome = await skillsSvc.upsertSkill(c.var.actor, slug, {
          title: body.title,
          summary: body.summary ?? "",
          instructions: body.instructions,
          tools: body.tools ?? [],
          global: body.forEveryone === true,
        });
        if (!outcome.ok) return outcomeError(c, outcome);
        const saved = (outcome.data.skills as RawSkill[]).find(
          (s) => s.slug === slug,
        );
        return c.json(
          mapSkill(
            saved ?? {
              id: slug,
              slug,
              ownerUserId: body.forEveryone === true ? null : c.var.actor.id,
              title: String(body.title ?? "").trim(),
              summary: typeof body.summary === "string" ? body.summary : "",
              instructions: String(body.instructions ?? "").trim(),
              origin: "custom",
              installedBy: null,
              grantedTo: [],
              tools: Array.isArray(body.tools) ? (body.tools as string[]) : [],
            },
            c,
          ),
          200,
        );
      },
    )
    .delete("/skills/:skillId", r1("deleteSkill", 204), async (c) => {
      if (!skillsSvc) return appsUnconfigured(c);
      const outcome = await skillsSvc.deleteSkill(
        c.var.actor,
        c.req.param("skillId"),
      );
      return outcome.ok ? c.body(null, 204) : outcomeError(c, outcome);
    })
    .get(
      "/skills/:skillId/team-grants",
      r1("getSkillTeamGrants", S.teamsListSchema),
      O.adminOnly("Only an admin can read a skill's teams."),
      (c) => c.json({ teams: [] as string[] }, 200),
    )
    .put(
      "/skills/:skillId/team-grants",
      r1("replaceSkillTeamGrants", S.teamsListSchema, S.teamsListSchema),
      O.adminOnly("Only an admin can grant a skill to teams."),
      replaceEmptyTeamGrants,
    )
    .get(
      "/app-directory",
      r2("listAppDirectory", {
        querySchema: z.object({
          search: z.string().optional(),
          source: z.string().optional(),
        }),
      }),
      async (c) => {
        const search = (c.req.query("search") ?? "").trim().toLowerCase();
        const source = c.req.query("source");
        const isAdmin = c.var.actor.role === "admin";
        if (source === "directory" && !isAdmin)
          return O.problem(
            c,
            403,
            "Only an admin can browse the wider app directory.",
            "admin_only",
          );
        const plugins = appsSvc ? await appsSvc.readPlugins(c.var.actor) : null;
        const added = new Set((plugins?.servers ?? []).map((s) => s.id));
        const matches = (...fields: string[]) =>
          !search || fields.some((f) => f.toLowerCase().includes(search));
        const catalogue =
          source === "directory"
            ? []
            : (plugins?.catalogue ?? [])
                .filter((e) => matches(e.title, e.summary))
                .map((e) => ({
                  id: `catalogue:${e.key}`,
                  source: "catalogue" as const,
                  title: e.title,
                  summary: e.summary,
                  appId: added.has(e.key) ? e.key : null,
                  vendor: e.vendor,
                  docsUrl: e.docsUrl,
                  auth: e.auth,
                  perInstance: Boolean(e.perInstance),
                  oneStep: Boolean(e.oneStep),
                }));
        const directory: Array<{
          id: string;
          source: "directory";
          title: string;
          summary: string;
          appId: string | null;
          logo: string | null;
          categories: string[];
          actionCount: number;
          classifiedCount: number | null;
          permissionCount: number | null;
          scopedActionCount: number | null;
          connectsWith: "sign-in" | "key" | "nothing";
        }> = [];
        if (
          source !== "catalogue" &&
          isAdmin &&
          appsSvc &&
          plugins?.composioConfigured
        ) {
          const outcome = await appsSvc.listDirectoryApps(c.var.actor, search);
          if (!outcome.ok) {
            if (source === "directory") return outcomeError(c, outcome);
          } else {
            const brokered = new Map(
              (plugins.servers ?? [])
                .map((s) => [brokeredToolkit(s.url), s.id] as const)
                .filter(([tk]) => tk !== null),
            );
            directory.push(
              ...outcome.data.apps
                .map((app) => ({
                  id: `directory:${app.slug}`,
                  source: "directory" as const,
                  title: app.name,
                  summary: app.description ?? "",
                  appId: brokered.get(app.slug) ?? null,
                  logo: app.logo ?? null,
                  categories: app.categories ?? [],
                  actionCount: app.actionCount ?? 0,
                  classifiedCount: app.classifiedCount ?? null,
                  permissionCount: app.permissionCount ?? null,
                  scopedActionCount: app.scopedActionCount ?? null,
                  connectsWith:
                    app.connection?.kind === "no-auth"
                      ? ("nothing" as const)
                      : app.connection?.kind === "fields"
                        ? ("key" as const)
                        : ("sign-in" as const),
                }))
                .sort(
                  (a, b) =>
                    a.title
                      .toLowerCase()
                      .localeCompare(b.title.toLowerCase()) ||
                    a.id.localeCompare(b.id),
                ),
            );
          }
        } else if (source === "directory") {
          return O.notAvailable(
            c,
            "The wider app directory isn't set up on this Supabots.",
            "directory_unavailable",
            503,
          );
        }
        return O.page(c, "entries", [...catalogue, ...directory]);
      },
    )
    .get("/app-setup", r2("getAppSetup"), async (c) => {
      const data = appsSvc ? await appsSvc.readPlugins(c.var.actor) : null;
      const directoryAvailable = Boolean(data?.composioConfigured);
      const provider = data?.provider;
      return c.json(
        {
          directoryAvailable,
          directoryProvider:
            directoryAvailable &&
            (provider === "composio" || provider === "arcade")
              ? provider
              : null,
          redirectUri: data?.redirectUri ?? null,
          authorizesPerAction: Boolean(data?.authorizesPerAction),
          botsMayCallBack: Boolean(data?.botsMayCallBack),
        },
        200,
      );
    })
    .get("/shortened-tool-names", r2("getShortenedToolNames"), (c) =>
      c.json({ names: {} as Record<string, string> }, 200),
    )
    .get(
      "/people/:personId/giveable-apps",
      r2("listGiveableApps"),
      O.selfOnlyMw,
      async (c) => {
        if (!accessSvc) return O.page(c, "apps", []);
        const rows = await accessSvc.listGiveableApps(c.var.actor);
        return O.page(
          c,
          "apps",
          rows.map((a) => ({
            id: a.key,
            title: a.displayName,
            logo: a.logo ?? null,
            account: a.account,
          })),
        );
      },
    );
}

export type SkillsRoutes = ReturnType<typeof createSkillsRoutes>;
