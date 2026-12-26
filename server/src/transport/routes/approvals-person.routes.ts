import { z } from "zod";
import {
  APPROVAL_DECISIONS,
  ApprovalNotFoundError,
  ApprovalRefusedError,
  RULE_BEHAVIOURS,
} from "../../approvals/types";
import { HeadlessToolSuspension } from "../../chat/headless-tools";
import type { TransportDeps } from "../deps";
import * as O from "../org";
import * as S from "../schemas";

const r = O.tagOp("Approvals");
const P = "/people/:personId";
const A = `${P}/approvals`;
const Q = `${P}/questions`;
const AR = `${P}/approval-rules`;
const CG = `${P}/conversation-grants`;
const pat = z.string().trim().min(1).max(300);

const ruleFields = {
  botId: pat,
  toolRef: pat,
  effect: pat,
  scope: pat,
  behaviour: z.enum(RULE_BEHAVIOURS),
};
const approvalRuleInSchema = z.strictObject({
  ...ruleFields,
  botId: pat.default("*"),
  effect: pat.default("*"),
  scope: pat.default("*"),
});
const approvalRulePatchSchema = z
  .strictObject(ruleFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Change at least one field.");
const prefInSchema = z.strictObject({
  enabled: S.bo,
  autoReview: S.bo,
  hostCommands: S.hostCmdPolicySchema.optional(),
});
const respInSchema = z.strictObject({
  response: z.string().trim().min(1).max(6000),
  inConversation: S.bo,
});
const decInSchema = z.strictObject({ decision: z.enum(APPROVAL_DECISIONS) });
const respondRes = z.object({ id: S.s, continueHere: S.b });
const computerStepReq = z.object({
  botId: S.s.min(1),
  conversation: z.unknown(),
});
const computerStepRes = z.object({
  outcome: z.enum(["done", "held", "waiting"]),
});

const mapPersonRule = (row: {
  id: string;
  botId: string;
  toolRef: string;
  effect: string;
  scope: string;
  behaviour: string;
  account?: string | null;
  kind?: string | null;
  createdAt: Date | string;
}) => ({
  id: row.id,
  botId: row.botId,
  toolRef: row.toolRef,
  effect: row.effect,
  scope: row.scope,
  behaviour: row.behaviour,
  account: row.account ?? null,
  kind: row.kind ?? null,
  createdAt: O.toIsoString(row.createdAt) ?? "",
});

function mapApprovalError(c: O.OrgContext, err: unknown) {
  if (err instanceof SyntaxError)
    return O.badRequest(c, "Supply a valid request.");
  if (err instanceof ApprovalNotFoundError) return O.notFound(c, err.message);
  if (err instanceof ApprovalRefusedError || err instanceof z.ZodError)
    return O.badRequest(c, err.message);
  throw err;
}

/** Org-scoped Person Approvals, Questions, Preferences, Rules & Grants (15 chained routes). */
export function createApprovalsPersonRoutes(deps: TransportDeps) {
  const svc = deps.coworker?.approvals;
  const self = O.selfOnlyMw;
  const run = O.svcRunner(
    svc,
    "Approvals aren't available on this server.",
    mapApprovalError,
    "approvals_unavailable",
    503,
  );

  async function readPreferences(userId: string) {
    if (!svc)
      return {
        enabled: false,
        autoReview: false,
        hostCommands: "ask",
        effectiveHostCommands: "ask",
      };
    const inbox = await svc.inbox(userId);
    const prefs = inbox.preferences;
    const hostCommands = prefs?.hostCommands ?? "ask";
    return {
      enabled: prefs?.enabled ?? inbox.enabled ?? false,
      autoReview: prefs?.autoReview ?? false,
      hostCommands,
      effectiveHostCommands: inbox.hostCommands ?? hostCommands,
    };
  }

  return O.orgFactory
    .createApp()
    .get(A, r.list("listApprovals", "approvals", S.rec), self, async (c) =>
      O.page(
        c,
        "approvals",
        svc ? ((await svc.inbox(c.var.actor.id)).requests ?? []) : [],
      ),
    )
    .post(
      `${A}/:approvalId/decide`,
      r("decideApproval", decInSchema, S.rec),
      self,
      (c) =>
        run(c, async (s) => {
          const id = c.req.param("approvalId");
          const parsed = decInSchema.parse(await O.readJsonBody(c));
          const req = await s.decide(c.var.actor.id, id, parsed.decision);
          const found = ((await s.inbox(c.var.actor.id)).requests ?? []).find(
            (x) => x.id === id,
          );
          return c.json(found ?? { id: req.id, status: req.status }, 200);
        }),
    )
    .get(Q, r.list("listQuestions", "questions", S.rec), self, async (c) =>
      O.page(
        c,
        "questions",
        svc ? ((await svc.inbox(c.var.actor.id)).questions ?? []) : [],
      ),
    )
    .post(
      `${Q}/:questionId/respond`,
      r("respondToQuestion", respInSchema, respondRes),
      self,
      (c) =>
        run(c, async (s) => {
          const parsed = respInSchema.parse(await O.readJsonBody(c));
          const ans = await s.answerQuestion(
            c.var.actor.id,
            c.req.param("questionId"),
            parsed.response,
            { inConversation: parsed.inConversation ?? false },
          );
          return c.json(
            {
              id: ans.id,
              continueHere:
                (ans as { continueHere?: boolean }).continueHere === true,
            },
            200,
          );
        }),
    )
    .post(`${Q}/:questionId/dismiss`, r("dismissQuestion", 204), self, (c) =>
      run(c, async (s) => {
        await s.dismissQuestion(c.var.actor.id, c.req.param("questionId"));
        return c.body(null, 204);
      }),
    )
    .get(
      `${P}/approval-preferences`,
      r("getApprovalPreferences", S.approvalPreferencesSchema),
      self,
      async (c) => c.json(await readPreferences(c.var.actor.id), 200),
    )
    .patch(
      `${P}/approval-preferences`,
      r("updateApprovalPreferences", prefInSchema, S.approvalPreferencesSchema),
      self,
      (c) =>
        run(c, async (s) => {
          const parsed = prefInSchema.parse(await O.readJsonBody(c));
          if (!s.store.policy) {
            if (parsed.enabled === undefined)
              throw new ApprovalRefusedError("Choose whether to ask first.");
            await s.store.setEnabled(c.var.actor.id, parsed.enabled);
          } else {
            await s.setPreferences(c.var.actor.id, parsed);
          }
          return c.json(await readPreferences(c.var.actor.id), 200);
        }),
    )
    .get(
      AR,
      r.list("listPersonApprovalRules", "approvalRules", S.approvalRuleSchema),
      self,
      async (c) => {
        const rules = svc
          ? ((await svc.inbox(c.var.actor.id)).rules ?? [])
          : [];
        return O.page(
          c,
          "approvalRules",
          rules.filter((x) => !x.revokedAt).map(mapPersonRule),
        );
      },
    )
    .post(
      AR,
      r(
        "createPersonApprovalRule",
        201,
        approvalRuleInSchema,
        S.approvalRuleSchema,
      ),
      self,
      (c) =>
        run(c, async (s) => {
          const input = approvalRuleInSchema.parse(await O.readJsonBody(c));
          return c.json(
            mapPersonRule(await s.createRule(c.var.actor.id, input)),
            201,
          );
        }),
    )
    .patch(
      `${AR}/:approvalRuleId`,
      r(
        "updatePersonApprovalRule",
        approvalRulePatchSchema,
        S.approvalRuleSchema,
      ),
      self,
      (c) =>
        run(c, async (s) => {
          const patch = approvalRulePatchSchema.parse(await O.readJsonBody(c));
          return c.json(
            mapPersonRule(
              await s.updateRule(
                c.var.actor.id,
                c.req.param("approvalRuleId"),
                patch,
              ),
            ),
            200,
          );
        }),
    )
    .delete(
      `${AR}/:approvalRuleId`,
      r("deletePersonApprovalRule", 204),
      self,
      (c) =>
        run(c, async (s) => {
          await s.revoke(c.var.actor.id, c.req.param("approvalRuleId"));
          return c.body(null, 204);
        }),
    )
    .get(
      CG,
      r.list("listConversationGrants", "conversationGrants", S.rec),
      self,
      async (c) =>
        O.page(
          c,
          "conversationGrants",
          svc
            ? ((await svc.inbox(c.var.actor.id)).conversationGrants ?? [])
            : [],
        ),
    )
    .delete(
      `${CG}/:conversationGrantId`,
      r("deleteConversationGrant", 204),
      self,
      (c) =>
        run(c, async (s) => {
          await s.revokeConversationGrant(
            c.var.actor.id,
            c.req.param("conversationGrantId"),
          );
          return c.body(null, 204);
        }),
    )
    .get(
      `${P}/approval-modes/:conversationId`,
      r("getApprovalMode", z.object({ asksEveryStep: S.b })),
      self,
      async (c) =>
        c.json(
          {
            asksEveryStep:
              (svc
                ? await svc.store.asksEveryChange?.(
                    c.var.actor.id,
                    c.req.param("conversationId"),
                  )
                : false) === true,
          },
          200,
        ),
    )
    .post(
      `${P}/computer-steps`,
      r("runComputerStep", computerStepReq, computerStepRes),
      self,
      async (c) => {
        const body = await O.readJsonObject(c);
        if (
          !body ||
          typeof body.botId !== "string" ||
          !body.botId ||
          !body.conversation
        )
          return O.badRequest(
            c,
            "Name the Bot and send the conversation.",
            "invalid_body",
          );
        return run(c, async (s) => {
          try {
            const result = await s.frontendAction(
              c.var.actor.id,
              body.botId as string,
              body.conversation,
            );
            if (
              result &&
              typeof result === "object" &&
              (result as { humanHasControl?: unknown }).humanHasControl === true
            )
              return c.json(
                { outcome: "held", ...(result as Record<string, unknown>) },
                200,
              );
            return c.json({ outcome: "done", result }, 200);
          } catch (error) {
            if (error instanceof HeadlessToolSuspension)
              return c.json(
                {
                  outcome: "waiting",
                  ...(error.waiting.requestId
                    ? { approvalId: error.waiting.requestId }
                    : {}),
                  reason: error.message ?? "Waiting for your approval.",
                },
                200,
              );
            throw error;
          }
        });
      },
    );
}

export type ApprovalsPersonRoutes = ReturnType<
  typeof createApprovalsPersonRoutes
>;
