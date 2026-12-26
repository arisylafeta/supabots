import { z } from "zod";
import * as O from "../org";

const r = O.tagOp("Approval rules");
const S = "/approval-settings";
const R = "/approval-rules";
const pat = z.string().trim().min(1).max(300);
const BEHAVIOURS = ["allow", "pre_approved", "ask", "hand_off"] as const;
const ACTION_KINDS = [
  "deleting",
  "sending",
  "sharing",
  "publishing",
  "payments",
  "credentials",
  "security_settings",
] as const;
const ACTION_KIND_POLICIES = ["open", "ask", "hand_off"] as const;

const ruleInSchema = z.strictObject({
  botId: pat.default("*"),
  toolRef: pat,
  effect: pat.default("*"),
  scope: pat.default("*"),
  behaviour: z.enum(BEHAVIOURS),
});
const rulePatchSchema = z
  .strictObject({
    botId: pat,
    toolRef: pat,
    effect: pat,
    scope: pat,
    behaviour: z.enum(BEHAVIOURS),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Change at least one field.");
const teamInSchema = z.strictObject({
  enforceAutoReview: z.boolean().optional(),
  customRulesEnabled: z.boolean().optional(),
  hostCommandsCap: z.enum(["ask", "allow", "never"]).optional(),
  actionKinds: z
    .partialRecord(z.enum(ACTION_KINDS), z.enum(ACTION_KIND_POLICIES))
    .optional(),
});

const DEFAULT_TEAM_SETTINGS = {
  enforceAutoReview: false,
  customRulesEnabled: true,
  hostCommandsCap: "allow",
  actionKinds: {},
};

type RawTeamRule = {
  id: string;
  botId: string;
  toolRef: string;
  effect: string;
  scope: string;
  behaviour: string;
  createdBy?: string | null;
  revokedAt?: Date | string | null;
  createdAt: Date | string;
};

const mapTeamRule = (row: RawTeamRule) => ({
  id: row.id,
  botId: row.botId,
  toolRef: row.toolRef,
  effect: row.effect,
  scope: row.scope,
  behaviour: row.behaviour,
  createdBy: row.createdBy ?? null,
  createdAt: O.toIsoString(row.createdAt) ?? "",
});

const mapErr = (c: O.OrgContext, err: unknown) => {
  if (err instanceof SyntaxError)
    return O.problem(c, 400, "Supply a valid request.");
  if (O.isNamedError(err, "ApprovalNotFoundError"))
    return O.problem(c, 404, err.message);
  if (O.isNamedError(err, "ApprovalRefusedError") || err instanceof z.ZodError)
    return O.problem(c, 400, err.message);
  throw err;
};

const gone = O.goneHandler("This endpoint has been removed.", "gone");

export interface ApprovalsOrgRouteDeps {
  coworker?: {
    approvals?: {
      inbox(userId: string): Promise<{
        team?: Record<string, unknown>;
        teamRules?: readonly RawTeamRule[];
      }>;
      setTeamSettings(
        userId: string,
        patch: z.infer<typeof teamInSchema>,
      ): Promise<Record<string, unknown>>;
      createTeamRule(
        userId: string,
        input: z.infer<typeof ruleInSchema>,
      ): Promise<RawTeamRule>;
      updateTeamRule(
        userId: string,
        id: string,
        patch: z.infer<typeof rulePatchSchema>,
      ): Promise<RawTeamRule>;
      revokeTeamRule(userId: string, id: string): Promise<unknown>;
    };
  };
}

/** Org-scoped Organization Approval Settings & Team Rules (9 chained routes). */
export function createApprovalsOrgRoutes(deps: ApprovalsOrgRouteDeps) {
  const svc = deps.coworker?.approvals;
  const run = O.svcRunner(
    svc,
    "Approvals aren't available on this server.",
    mapErr,
    "approvals_unavailable",
    503,
  );

  return O.orgFactory
    .createApp()
    .get(S, r("getApprovalSettings"), async (c) => {
      const team = svc ? (await svc.inbox(c.var.actor.id)).team : undefined;
      return c.json({ ...DEFAULT_TEAM_SETTINGS, ...(team ?? {}) }, 200);
    })
    .patch(
      S,
      r("updateApprovalSettings"),
      O.adminOnly("Only an admin can change the approval settings."),
      (c) =>
        run(c, async (s) => {
          const patch = teamInSchema.parse(await O.readJsonBody(c));
          const updated = await s.setTeamSettings(c.var.actor.id, patch);
          return c.json({ ...DEFAULT_TEAM_SETTINGS, ...updated }, 200);
        }),
    )
    .get(R, r("listApprovalRules"), async (c) => {
      const rules = svc
        ? ((await svc.inbox(c.var.actor.id)).teamRules ?? [])
        : [];
      const approvalRules = rules.filter((x) => !x.revokedAt).map(mapTeamRule);
      return c.json({ approvalRules, nextCursor: null }, 200);
    })
    .post(
      `${R}/translate`,
      r("translateApprovalRules"),
      O.adminOnly("Only an admin can describe approval rules."),
      gone,
    )
    .post(
      `${R}/replay`,
      r("replayApprovalRules"),
      O.adminOnly("Only an admin can replay approval rules."),
      gone,
    )
    .post(
      `${R}/batch-create`,
      r("batchCreateApprovalRules", 201),
      O.adminOnly("Only an admin can save approval rules."),
      gone,
    )
    .post(
      R,
      r("createApprovalRule", 201),
      O.adminOnly("Only an admin can save an approval rule."),
      (c) =>
        run(c, async (s) => {
          const input = ruleInSchema.parse(await O.readJsonBody(c));
          return c.json(
            mapTeamRule(await s.createTeamRule(c.var.actor.id, input)),
            201,
          );
        }),
    )
    .patch(
      `${R}/:approvalRuleId`,
      r("updateApprovalRule"),
      O.adminOnly("Only an admin can change an approval rule."),
      (c) =>
        run(c, async (s) => {
          const patch = rulePatchSchema.parse(await O.readJsonBody(c));
          const row = await s.updateTeamRule(
            c.var.actor.id,
            c.req.param("approvalRuleId"),
            patch,
          );
          return c.json(mapTeamRule(row), 200);
        }),
    )
    .delete(
      `${R}/:approvalRuleId`,
      r("deleteApprovalRule", 204),
      O.adminOnly("Only an admin can remove an approval rule."),
      (c) =>
        run(c, async (s) => {
          await s.revokeTeamRule(c.var.actor.id, c.req.param("approvalRuleId"));
          return c.body(null, 204);
        }),
    );
}

export type ApprovalsOrgRoutes = ReturnType<typeof createApprovalsOrgRoutes>;
