import type { ApprovalService } from "../../approvals/service";
import { HeadlessToolSuspension } from "../../chat/headless-tools";
import * as O from "../org";
import {
  approvalRuleInSchema,
  approvalRulePatchSchema,
  mapApprovalError,
  type RawApprovalRule,
} from "./approvals-person.routes";

const r = O.tagOp("Approvals");
const P = "/people/:personId";
const AR = `${P}/approval-rules`;
const CG = `${P}/conversation-grants`;

const mapPersonRule = (row: RawApprovalRule) => ({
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

export interface ApprovalsPersonRulesRouteDeps {
  coworker?: { approvals?: ApprovalService };
}

/** Org-scoped Person Approval Rules, Conversation Grants, Modes & Computer Steps (8 chained routes). */
export function createApprovalsPersonRulesRoutes(
  deps: ApprovalsPersonRulesRouteDeps,
) {
  const svc = deps.coworker?.approvals;
  const self = O.selfOnlyMw;
  const run = O.svcRunner(
    svc,
    "Approvals aren't available on this server.",
    mapApprovalError,
    "approvals_unavailable",
    503,
  );

  return O.orgFactory
    .createApp()
    .get(AR, r("listPersonApprovalRules"), self, async (c) => {
      const rules = svc ? ((await svc.inbox(c.var.actor.id)).rules ?? []) : [];
      const approvalRules = rules
        .filter((x) => !x.revokedAt)
        .map(mapPersonRule);
      return c.json({ approvalRules, nextCursor: null }, 200);
    })
    .post(AR, r("createPersonApprovalRule", 201), self, (c) =>
      run(c, async (s) => {
        const input = approvalRuleInSchema.parse(await O.readJsonBody(c));
        return c.json(
          mapPersonRule(await s.createRule(c.var.actor.id, input)),
          201,
        );
      }),
    )
    .patch(`${AR}/:approvalRuleId`, r("updatePersonApprovalRule"), self, (c) =>
      run(c, async (s) => {
        const patch = approvalRulePatchSchema.parse(await O.readJsonBody(c));
        const row = await s.updateRule(
          c.var.actor.id,
          c.req.param("approvalRuleId"),
          patch,
        );
        return c.json(mapPersonRule(row), 200);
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
    .get(CG, r("listConversationGrants"), self, async (c) => {
      const conversationGrants = svc
        ? ((await svc.inbox(c.var.actor.id)).conversationGrants ?? [])
        : [];
      return c.json({ conversationGrants, nextCursor: null }, 200);
    })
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
      r("getApprovalMode"),
      self,
      async (c) => {
        const asks = svc
          ? await svc.store.asksEveryChange?.(
              c.var.actor.id,
              c.req.param("conversationId"),
            )
          : false;
        return c.json({ asksEveryStep: asks === true }, 200);
      },
    )
    .post(`${P}/computer-steps`, r("runComputerStep"), self, async (c) => {
      const body = await O.readJsonObject(c);
      if (
        !body ||
        typeof body.botId !== "string" ||
        !body.botId ||
        !body.conversation
      )
        return O.problem(
          c,
          400,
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
          if (error instanceof HeadlessToolSuspension) {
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
          }
          throw error;
        }
      });
    });
}

export type ApprovalsPersonRulesRoutes = ReturnType<
  typeof createApprovalsPersonRulesRoutes
>;
