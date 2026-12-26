import { z } from "zod";
import { afterExposureChange } from "../../plugins/exposure-change";
import type { SharedUseStore } from "../../plugins/shared-use-store";
import {
  TeamBotForbiddenError,
  TeamBotNotFoundError,
  TeamBotRefusedError,
  type TeamBots,
} from "../../team-bots/team-bots";
import * as O from "../org";

const r1 = O.tagOp("Team Bots");
const r2 = O.tagOp("What-if");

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

type TeamBotRow = Awaited<ReturnType<TeamBots["list"]>>[number];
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
  ...(b.assignments !== undefined ? { assignedGroups: b.assignments } : {}),
});

function mapErr(c: O.OrgContext, error: unknown) {
  if (error instanceof TeamBotForbiddenError)
    return O.problem(c, 403, error.message);
  if (error instanceof TeamBotNotFoundError)
    return O.problem(c, 404, error.message, { code: "team_bot_not_found" });
  if (error instanceof TeamBotRefusedError || error instanceof z.ZodError)
    return O.problem(c, 400, error.message);
  throw error;
}

export interface TeamBotsRouteDeps {
  coworker?: { teamBots?: TeamBots; shared?: { use: SharedUseStore } };
}

/** Org-scoped Team Bots & What-If routes (12 chained routes). */
export function createTeamBotsRoutes(deps: TeamBotsRouteDeps) {
  const teamBots = deps.coworker?.teamBots;
  const sharedUse = deps.coworker?.shared?.use;
  const notFound = (c: O.OrgContext) =>
    O.problem(c, 404, "Team Bot not found.", { code: "team_bot_not_found" });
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
    .get("/team-bots", r1("listTeamBots"), async (c) => {
      if (!teamBots) return c.json({ teamBots: [], nextCursor: null }, 200);
      const rows = await teamBots.list(c.var.actor);
      c.header("cache-control", "private, no-store");
      return c.json({ teamBots: rows.map(mapTeamBot), nextCursor: null }, 200);
    })
    .get("/team-bots/:botId", r1("getTeamBot"), async (c) => {
      const found = await findBot(c, c.req.param("botId"));
      if (!found) return notFound(c);
      c.header("cache-control", "private, no-store");
      return c.json({ teamBot: found }, 200);
    })
    .put("/team-bots/:botId", r1("publishTeamBot"), async (c) => {
      const raw = (await O.readJsonObject(c)) ?? {};
      if (Array.isArray(raw.teams) && raw.teams.length > 0) {
        return O.problem(
          c,
          400,
          "Teams are not available in this deployment.",
          {
            code: "invalid_request",
          },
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
    })
    .delete("/team-bots/:botId", r1("unpublishTeamBot", 204), (c) =>
      run(c, async (tb) => {
        await tb.unpublish(c.var.actor, c.req.param("botId"));
        return c.body(null, 204);
      }),
    )
    .put(
      "/team-bots/:botId/group-assignments/:group",
      r1("assignTeamBot"),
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
      r1("answerTeamBotConsent", 204),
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
    .get("/what-if/vocabulary", r2("getWhatIfVocabulary"), whatIfAdmin, (c) =>
      c.json({ bots: [], people: [], groups: [], teams: [], apps: [] }, 200),
    )
    .post("/what-if/ask", r2("askWhatIf"), whatIfAdmin, noWhatIf)
    .post("/what-if/check", r2("checkWhatIf"), whatIfAdmin, noWhatIf)
    .get(
      "/what-if/explanations/:auditEventId",
      r2("explainAuditEvent"),
      whatIfAdmin,
      (c) =>
        O.problem(c, 404, "Audit event not found.", {
          code: "audit_event_not_found",
        }),
    );
}

export type TeamBotsRoutes = ReturnType<typeof createTeamBotsRoutes>;
