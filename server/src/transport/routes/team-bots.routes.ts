import { z } from "zod";
import { afterExposureChange } from "../../plugins/exposure-change";
import {
  TeamBotForbiddenError,
  TeamBotNotFoundError,
  TeamBotRefusedError,
  type TeamBots,
} from "../../team-bots/team-bots";
import type { TransportDeps } from "../deps";
import * as O from "../org";
import * as S from "../schemas";

const r1 = O.tagOp("Team Bots");
const r2 = O.tagOp("What-if");
const teamBotSchema = z.object({
  botId: z.string(),
  name: z.string(),
  title: z.string(),
  roleDescription: z.string(),
  mine: z.boolean(),
  audience: z.string(),
  publishedAt: z.string().nullable(),
  assigned: z.boolean(),
  visibleToTeam: z.boolean(),
});
const teamBotsPage = S.pageSchema("teamBots", teamBotSchema);
const teamBotWrap = S.wrapSchema("teamBot", teamBotSchema);
const exposedTeamBotRes = z.object({
  teamBot: teamBotSchema,
  sharedApps: S.sharedAppsAfterChangeSchema,
});
const whatIfVocabRes = z.object({
  bots: z.array(z.string()),
  people: z.array(z.string()),
  groups: z.array(z.string()),
  teams: z.array(z.string()),
  apps: z.array(z.string()),
});

export const teamBotPublishSchema = z.strictObject({
  audience: z.enum(["team", "people"]),
  emails: z.array(z.string().max(320)).max(200).default([]),
  groups: z.array(z.string().max(200)).max(100).default([]),
});
export const teamBotConsentSchema = z.strictObject({
  serverId: z.string().min(1).max(200),
  decision: z.enum([
    "allow_once",
    "allow_always",
    "allow_all_team_bots",
    "skip",
  ]),
});

type TeamBotRow = Awaited<ReturnType<TeamBots["list"]>>[number] & {
  teams?: string[];
};
const mapTeamBot = (b: TeamBotRow) => ({
  botId: b.id,
  name: b.name,
  title: b.title,
  roleDescription: b.roleDescription,
  mine: Boolean(b.mine),
  audience: b.audience,
  publishedAt: b.publishedAt,
  assigned: Boolean(b.assigned),
  visibleToTeam: Boolean(b.visibleToTeam),
  ...(b.people !== undefined ? { people: b.people } : {}),
  ...(b.groups !== undefined ? { groups: b.groups } : {}),
  ...(b.teams !== undefined ? { teams: b.teams } : {}),
  ...(b.assignments !== undefined ? { assignedGroups: b.assignments } : {}),
});

function mapErr(c: O.OrgContext, error: unknown) {
  if (error instanceof TeamBotForbiddenError)
    return O.problem(c, 403, error.message);
  if (error instanceof TeamBotNotFoundError)
    return O.notFound(c, error.message, "team_bot_not_found");
  if (error instanceof TeamBotRefusedError || error instanceof z.ZodError)
    return O.badRequest(c, error.message);
  throw error;
}

/** Org-scoped Team Bots & What-If routes (12 chained routes). */
export function createTeamBotsRoutes(deps: TransportDeps) {
  const teamBots = deps.coworker?.teamBots;
  const sharedUse = deps.coworker?.shared?.use;
  const notFound = (c: O.OrgContext) =>
    O.notFound(c, "Team Bot not found.", "team_bot_not_found");
  const noTeamBots = (c: O.OrgContext) =>
    O.unavail(
      c,
      "Team Bots are not configured on this deployment.",
      "team_bots_not_configured",
    );
  const whatIfAdmin = O.adminOnly("Only an admin can ask what-if questions.");
  const noWhatIf = (c: O.OrgContext) =>
    O.unavail(
      c,
      "What-if simulation is not configured on this deployment.",
      "what_if_not_configured",
    );

  async function findBot(c: O.OrgContext, botId: string) {
    if (!teamBots) return null;
    const match = (await teamBots.list(c.var.actor)).find(
      (r) => r.id === botId,
    );
    return match ? mapTeamBot(match) : null;
  }

  async function run<R>(c: O.OrgContext, fn: (tb: TeamBots) => Promise<R>) {
    if (!teamBots) return notFound(c);
    try {
      return await fn(teamBots);
    } catch (error) {
      return mapErr(c, error);
    }
  }

  async function answerExposed(c: O.OrgContext, botId: string) {
    const sharedApps = await afterExposureChange(sharedUse, c.var.actor, botId);
    const found = await findBot(c, botId);
    if (!found) return notFound(c);
    c.header("cache-control", "private, no-store");
    return c.json(
      {
        teamBot: found,
        sharedApps: sharedApps ?? { approved: [], needsApproval: [] },
      },
      200,
    );
  }

  return O.orgFactory
    .createApp()
    .get("/team-bots", r1.list("listTeamBots", teamBotsPage), async (c) => {
      if (!teamBots) return O.page(c, "teamBots", []);
      const rows = await teamBots.list(c.var.actor);
      c.header("cache-control", "private, no-store");
      return O.page(c, "teamBots", rows.map(mapTeamBot));
    })
    .get("/team-bots/:botId", r1("getTeamBot", teamBotWrap), async (c) => {
      const found = await findBot(c, c.req.param("botId"));
      if (!found) return notFound(c);
      c.header("cache-control", "private, no-store");
      return c.json({ teamBot: found }, 200);
    })
    .put(
      "/team-bots/:botId",
      r1("publishTeamBot", teamBotPublishSchema, exposedTeamBotRes),
      async (c) => {
        const raw = (await O.readJsonObject(c)) ?? {};
        if (Array.isArray(raw.teams) && raw.teams.length > 0) {
          return O.badRequest(
            c,
            "Teams are not available in this deployment.",
            "invalid_request",
          );
        }
        if (!teamBots) return noTeamBots(c);
        return run(c, async (tb) => {
          const botId = c.req.param("botId");
          await tb.publish(
            c.var.actor,
            botId,
            teamBotPublishSchema.parse({
              audience: raw.audience,
              ...(raw.emails !== undefined ? { emails: raw.emails } : {}),
              ...(raw.groups !== undefined ? { groups: raw.groups } : {}),
            }),
          );
          return answerExposed(c, botId);
        });
      },
    )
    .delete("/team-bots/:botId", r1("unpublishTeamBot", 204), (c) =>
      run(c, async (tb) => {
        await tb.unpublish(c.var.actor, c.req.param("botId"));
        return c.body(null, 204);
      }),
    )
    .put(
      "/team-bots/:botId/group-assignments/:group",
      r1("assignTeamBot", exposedTeamBotRes),
      O.adminOnly("Only an admin can assign a Team Bot."),
      (c) => {
        if (!teamBots) return noTeamBots(c);
        return run(c, async (tb) => {
          const botId = c.req.param("botId");
          await tb.assign(c.var.actor, botId, c.req.param("group"));
          return answerExposed(c, botId);
        });
      },
    )
    .delete(
      "/team-bots/:botId/group-assignments/:group",
      r1("unassignTeamBot", 204),
      O.adminOnly("Only an admin can unassign a Team Bot."),
      (c) =>
        run(c, async (tb) => {
          await tb.unassign(
            c.var.actor,
            c.req.param("botId"),
            decodeURIComponent(c.req.param("group")),
          );
          return c.body(null, 204);
        }),
    )
    .post(
      "/team-bots/:botId/answer-consent",
      r1("answerTeamBotConsent", 204, teamBotConsentSchema),
      (c) =>
        run(c, async (tb) => {
          const input = teamBotConsentSchema.parse(await O.readJsonBody(c));
          await tb.consent(
            c.var.actor,
            c.req.param("botId"),
            input.serverId,
            input.decision,
          );
          return c.body(null, 204);
        }),
    )
    .post(
      "/people/:personId/clear-team-bot-consents",
      r1("clearTeamBotConsents", 204),
      O.selfOnlyMw,
      async (c) => {
        if (teamBots) await teamBots.clearConsents(c.var.actor);
        return c.body(null, 204);
      },
    )
    .get(
      "/what-if/vocabulary",
      r2("getWhatIfVocabulary", whatIfVocabRes),
      whatIfAdmin,
      (c) =>
        c.json({ bots: [], people: [], groups: [], teams: [], apps: [] }, 200),
    )
    .post(
      "/what-if/ask",
      r2("askWhatIf", z.object({ question: S.s }), S.rec),
      whatIfAdmin,
      noWhatIf,
    )
    .post(
      "/what-if/check",
      r2("checkWhatIf", z.object({ action: S.rec, question: S.so }), S.rec),
      whatIfAdmin,
      noWhatIf,
    )
    .get(
      "/what-if/explanations/:auditEventId",
      r2("explainAuditEvent", S.rec),
      whatIfAdmin,
      (c) => O.notFound(c, "Audit event not found.", "audit_event_not_found"),
    );
}

export type TeamBotsRoutes = ReturnType<typeof createTeamBotsRoutes>;
