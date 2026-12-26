import { z } from "zod";
import type { ApprovalService } from "../../approvals/service";
import {
  APPROVAL_DECISIONS,
  ApprovalNotFoundError,
  ApprovalRefusedError,
  RULE_BEHAVIOURS,
} from "../../approvals/types";
import * as O from "../org";

const route = O.tagOp("Approvals");
const pat = z.string().trim().min(1).max(300);

export const approvalRuleInSchema = z.strictObject({
  botId: pat.default("*"),
  toolRef: pat,
  effect: pat.default("*"),
  scope: pat.default("*"),
  behaviour: z.enum(RULE_BEHAVIOURS),
});
export const approvalRulePatchSchema = z
  .strictObject({
    botId: pat,
    toolRef: pat,
    effect: pat,
    scope: pat,
    behaviour: z.enum(RULE_BEHAVIOURS),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Change at least one field.");
const prefInSchema = z.strictObject({
  enabled: z.boolean().optional(),
  autoReview: z.boolean().optional(),
  hostCommands: z.enum(["ask", "allow", "never"]).optional(),
});
const respInSchema = z.strictObject({
  response: z.string().trim().min(1).max(6000),
  inConversation: z.boolean().optional(),
});
const decInSchema = z.strictObject({ decision: z.enum(APPROVAL_DECISIONS) });

export type RawApprovalRule = {
  id: string;
  botId: string;
  toolRef: string;
  effect: string;
  scope: string;
  behaviour: string;
  account?: string | null;
  kind?: string | null;
  createdBy?: string | null;
  revokedAt?: Date | string | null;
  createdAt: Date | string;
};

export function mapApprovalError(c: O.OrgContext, err: unknown) {
  if (err instanceof SyntaxError)
    return O.problem(c, 400, "Supply a valid request.");
  if (err instanceof ApprovalNotFoundError)
    return O.problem(c, 404, err.message);
  if (err instanceof ApprovalRefusedError || err instanceof z.ZodError)
    return O.problem(c, 400, err.message);
  throw err;
}

export const approvalsUnavailable = (c: O.OrgContext) =>
  O.unavail(
    c,
    "Approvals aren't available on this server.",
    "approvals_unavailable",
  );

export interface ApprovalsPersonRouteDeps {
  coworker?: { approvals?: ApprovalService };
}

/** Org-scoped Person Approvals Inbox, Questions & Preferences (7 chained routes). */
export function createApprovalsPersonRoutes(deps: ApprovalsPersonRouteDeps) {
  const svc = deps.coworker?.approvals;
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
    .get(
      "/people/:personId/approvals",
      route("listApprovals"),
      O.selfOnlyMw,
      async (c) =>
        c.json(
          {
            approvals: svc
              ? ((await svc.inbox(c.var.actor.id)).requests ?? [])
              : [],
            nextCursor: null,
          },
          200,
        ),
    )
    .post(
      "/people/:personId/approvals/:approvalId/decide",
      route("decideApproval"),
      O.selfOnlyMw,
      (c) =>
        run(c, async (s) => {
          const id = c.req.param("approvalId");
          const parsed = decInSchema.parse(await O.readJsonBody(c));
          const req = await s.decide(c.var.actor.id, id, parsed.decision);
          const found = ((await s.inbox(c.var.actor.id)).requests ?? []).find(
            (r) => r.id === id,
          );
          return c.json(found ?? { id: req.id, status: req.status }, 200);
        }),
    )
    .get(
      "/people/:personId/questions",
      route("listQuestions"),
      O.selfOnlyMw,
      async (c) =>
        c.json(
          {
            questions: svc
              ? ((await svc.inbox(c.var.actor.id)).questions ?? [])
              : [],
            nextCursor: null,
          },
          200,
        ),
    )
    .post(
      "/people/:personId/questions/:questionId/respond",
      route("respondToQuestion"),
      O.selfOnlyMw,
      (c) =>
        run(c, async (s) => {
          const parsed = respInSchema.parse(await O.readJsonBody(c));
          const ans = await s.answerQuestion(
            c.var.actor.id,
            c.req.param("questionId"),
            parsed.response,
            {
              inConversation: parsed.inConversation ?? false,
            },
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
    .post(
      "/people/:personId/questions/:questionId/dismiss",
      route("dismissQuestion", 204),
      O.selfOnlyMw,
      (c) =>
        run(c, async (s) => {
          await s.dismissQuestion(c.var.actor.id, c.req.param("questionId"));
          return c.body(null, 204);
        }),
    )
    .get(
      "/people/:personId/approval-preferences",
      route("getApprovalPreferences"),
      O.selfOnlyMw,
      async (c) => c.json(await readPreferences(c.var.actor.id), 200),
    )
    .patch(
      "/people/:personId/approval-preferences",
      route("updateApprovalPreferences"),
      O.selfOnlyMw,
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
    );
}

export type ApprovalsPersonRoutes = ReturnType<
  typeof createApprovalsPersonRoutes
>;
