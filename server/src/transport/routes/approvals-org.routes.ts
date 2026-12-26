import { z } from "zod";
import * as O from "../org";
import * as Sc from "../schemas";

const r = O.tagOp("Approval rules");
const S = "/approval-settings";
const R = "/approval-rules";
const pat = z.string().trim().min(1).max(300);
const ruleInSchema = z.strictObject({
  botId: pat.default("*"),
  toolRef: pat,
  effect: pat.default("*"),
  scope: pat.default("*"),
  behaviour: Sc.ruleBehaviourSchema,
});
const rulePatchSchema = z
  .strictObject({
    botId: pat,
    toolRef: pat,
    effect: pat,
    scope: pat,
    behaviour: Sc.ruleBehaviourSchema,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Change at least one field.");
const teamInSchema = z.strictObject({
  enforceAutoReview: Sc.bo,
  customRulesEnabled: Sc.bo,
  hostCommandsCap: Sc.hostCmdPolicySchema.optional(),
  actionKinds: z
    .partialRecord(Sc.actionKindSchema, z.enum(["open", "ask", "hand_off"]))
    .optional(),
});

type TeamSettings = z.infer<typeof Sc.approvalSettingsSchema>;
const DEFAULT_TEAM_SETTINGS: TeamSettings = {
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
  behaviour: row.behaviour as z.infer<typeof Sc.ruleBehaviourSchema>,
  createdBy: row.createdBy ?? null,
  createdAt: O.toIsoString(row.createdAt) ?? "",
});

const mapErr = (c: O.OrgContext, err: unknown) => {
  if (err instanceof SyntaxError)
    return O.badRequest(c, "Supply a valid request.");
  if (O.isNamedError(err, "ApprovalNotFoundError"))
    return O.notFound(c, err.message);
  if (O.isNamedError(err, "ApprovalRefusedError") || err instanceof z.ZodError)
    return O.badRequest(c, err.message);
  throw err;
};

const gone = O.goneHandler("This endpoint has been removed.", "gone");

export interface ApprovalsOrgRouteDeps {
  coworker?: {
    approvals?: {
      inbox(userId: string): Promise<{
        team?: Partial<TeamSettings>;
        teamRules?: readonly RawTeamRule[];
      }>;
      setTeamSettings(
        userId: string,
        patch: z.infer<typeof teamInSchema>,
      ): Promise<Partial<TeamSettings>>;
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
    .get(S, r("getApprovalSettings", Sc.approvalSettingsSchema), async (c) => {
      const team = svc ? (await svc.inbox(c.var.actor.id)).team : undefined;
      return c.json({ ...DEFAULT_TEAM_SETTINGS, ...(team ?? {}) }, 200);
    })
    .patch(
      S,
      r("updateApprovalSettings", teamInSchema, Sc.approvalSettingsSchema),
      O.adminOnly("Only an admin can change the approval settings."),
      (c) =>
        run(c, async (s) => {
          const patch = teamInSchema.parse(await O.readJsonBody(c));
          const updated = await s.setTeamSettings(c.var.actor.id, patch);
          return c.json({ ...DEFAULT_TEAM_SETTINGS, ...updated }, 200);
        }),
    )
    .get(
      R,
      r.list("listApprovalRules", "approvalRules", Sc.approvalRuleSchema),
      async (c) => {
        const rules = svc
          ? ((await svc.inbox(c.var.actor.id)).teamRules ?? [])
          : [];
        const approvalRules = rules
          .filter((x) => !x.revokedAt)
          .map(mapTeamRule);
        return O.page(c, "approvalRules", approvalRules);
      },
    )
    .post(
      `${R}/translate`,
      r("translateApprovalRules", z.object({ text: Sc.s }), Sc.rec),
      O.adminOnly("Only an admin can describe approval rules."),
      gone,
    )
    .post(
      `${R}/replay`,
      r(
        "replayApprovalRules",
        z.object({ rules: z.array(ruleInSchema) }),
        Sc.rec,
      ),
      O.adminOnly("Only an admin can replay approval rules."),
      gone,
    )
    .post(
      `${R}/batch-create`,
      r(
        "batchCreateApprovalRules",
        201,
        z.object({ rules: z.array(ruleInSchema) }),
        Sc.pageSchema("approvalRules", Sc.approvalRuleSchema),
      ),
      O.adminOnly("Only an admin can save approval rules."),
      gone,
    )
    .post(
      R,
      r("createApprovalRule", 201, ruleInSchema, Sc.approvalRuleSchema),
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
      r("updateApprovalRule", rulePatchSchema, Sc.approvalRuleSchema),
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
