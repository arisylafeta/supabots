import { z } from "zod";
import * as O from "../org";

const route = O.tagOp("Approval rules");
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

const mapTeamRule = (r: RawTeamRule) => ({
  id: r.id,
  botId: r.botId,
  toolRef: r.toolRef,
  effect: r.effect,
  scope: r.scope,
  behaviour: r.behaviour,
  createdBy: r.createdBy ?? null,
  createdAt: O.toIsoString(r.createdAt) ?? "",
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

const goneRule = O.goneHandler("This endpoint has been removed.", "gone");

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
    .get("/approval-settings", route("getApprovalSettings"), async (c) => {
      const team = svc ? (await svc.inbox(c.var.actor.id)).team : undefined;
      return c.json({ ...DEFAULT_TEAM_SETTINGS, ...(team ?? {}) }, 200);
    })
    .patch(
      "/approval-settings",
      route("updateApprovalSettings"),
      O.adminOnly("Only an admin can change the approval settings."),
      (c) =>
        run(c, async (s) =>
          c.json(
            {
              ...DEFAULT_TEAM_SETTINGS,
              ...(await s.setTeamSettings(
                c.var.actor.id,
                teamInSchema.parse(await O.readJsonBody(c)),
              )),
            },
            200,
          ),
        ),
    )
    .get("/approval-rules", route("listApprovalRules"), async (c) => {
      const rules = svc
        ? ((await svc.inbox(c.var.actor.id)).teamRules ?? [])
        : [];
      return c.json(
        {
          approvalRules: rules.filter((r) => !r.revokedAt).map(mapTeamRule),
          nextCursor: null,
        },
        200,
      );
    })
    .post(
      "/approval-rules/translate",
      route("translateApprovalRules"),
      O.adminOnly("Only an admin can describe approval rules."),
      goneRule,
    )
    .post(
      "/approval-rules/replay",
      route("replayApprovalRules"),
      O.adminOnly("Only an admin can replay approval rules."),
      goneRule,
    )
    .post(
      "/approval-rules/batch-create",
      route("batchCreateApprovalRules", 201),
      O.adminOnly("Only an admin can save approval rules."),
      goneRule,
    )
    .post(
      "/approval-rules",
      route("createApprovalRule", 201),
      O.adminOnly("Only an admin can save an approval rule."),
      (c) =>
        run(c, async (s) =>
          c.json(
            mapTeamRule(
              await s.createTeamRule(
                c.var.actor.id,
                ruleInSchema.parse(await O.readJsonBody(c)),
              ),
            ),
            201,
          ),
        ),
    )
    .patch(
      "/approval-rules/:approvalRuleId",
      route("updateApprovalRule"),
      O.adminOnly("Only an admin can change an approval rule."),
      (c) =>
        run(c, async (s) =>
          c.json(
            mapTeamRule(
              await s.updateTeamRule(
                c.var.actor.id,
                c.req.param("approvalRuleId"),
                rulePatchSchema.parse(await O.readJsonBody(c)),
              ),
            ),
            200,
          ),
        ),
    )
    .delete(
      "/approval-rules/:approvalRuleId",
      route("deleteApprovalRule", 204),
      O.adminOnly("Only an admin can remove an approval rule."),
      (c) =>
        run(c, async (s) => {
          await s.revokeTeamRule(c.var.actor.id, c.req.param("approvalRuleId"));
          return c.body(null, 204);
        }),
    );
}

export type ApprovalsOrgRoutes = ReturnType<typeof createApprovalsOrgRoutes>;
