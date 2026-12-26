import type { ApprovalService } from "../../approvals/service";
import { HeadlessToolSuspension } from "../../chat/headless-tools";
import * as O from "../org";
import {
  approvalRuleInSchema,
  approvalRulePatchSchema,
  mapApprovalError,
  type RawApprovalRule,
} from "./approvals-person.routes";

const route = O.tagOp("Approvals");

const mapPersonRule = (r: RawApprovalRule) => ({
  id: r.id,
  botId: r.botId,
  toolRef: r.toolRef,
  effect: r.effect,
  scope: r.scope,
  behaviour: r.behaviour,
  account: r.account ?? null,
  kind: r.kind ?? null,
  createdAt: O.toIsoString(r.createdAt) ?? "",
});

export interface ApprovalsPersonRulesRouteDeps {
  coworker?: { approvals?: ApprovalService };
}

/** Org-scoped Person Approval Rules, Conversation Grants, Modes & Computer Steps (8 chained routes). */
export function createApprovalsPersonRulesRoutes(
  deps: ApprovalsPersonRulesRouteDeps,
) {
  const svc = deps.coworker?.approvals;
  const run = O.svcRunner(
    svc,
    "Approvals aren't available on this server.",
    mapApprovalError,
    "approvals_unavailable",
    503,
  );

  return O.orgFactory
    .createApp()
    .get(
      "/people/:personId/approval-rules",
      route("listPersonApprovalRules"),
      O.selfOnlyMw,
      async (c) => {
        const rules = svc
          ? ((await svc.inbox(c.var.actor.id)).rules ?? [])
          : [];
        return c.json(
          {
            approvalRules: rules.filter((r) => !r.revokedAt).map(mapPersonRule),
            nextCursor: null,
          },
          200,
        );
      },
    )
    .post(
      "/people/:personId/approval-rules",
      route("createPersonApprovalRule", 201),
      O.selfOnlyMw,
      (c) =>
        run(c, async (s) =>
          c.json(
            mapPersonRule(
              await s.createRule(
                c.var.actor.id,
                approvalRuleInSchema.parse(await O.readJsonBody(c)),
              ),
            ),
            201,
          ),
        ),
    )
    .patch(
      "/people/:personId/approval-rules/:approvalRuleId",
      route("updatePersonApprovalRule"),
      O.selfOnlyMw,
      (c) =>
        run(c, async (s) =>
          c.json(
            mapPersonRule(
              await s.updateRule(
                c.var.actor.id,
                c.req.param("approvalRuleId"),
                approvalRulePatchSchema.parse(await O.readJsonBody(c)),
              ),
            ),
            200,
          ),
        ),
    )
    .delete(
      "/people/:personId/approval-rules/:approvalRuleId",
      route("deletePersonApprovalRule", 204),
      O.selfOnlyMw,
      (c) =>
        run(c, async (s) => {
          await s.revoke(c.var.actor.id, c.req.param("approvalRuleId"));
          return c.body(null, 204);
        }),
    )
    .get(
      "/people/:personId/conversation-grants",
      route("listConversationGrants"),
      O.selfOnlyMw,
      async (c) =>
        c.json(
          {
            conversationGrants: svc
              ? ((await svc.inbox(c.var.actor.id)).conversationGrants ?? [])
              : [],
            nextCursor: null,
          },
          200,
        ),
    )
    .delete(
      "/people/:personId/conversation-grants/:conversationGrantId",
      route("deleteConversationGrant", 204),
      O.selfOnlyMw,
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
      "/people/:personId/approval-modes/:conversationId",
      route("getApprovalMode"),
      O.selfOnlyMw,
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
    .post(
      "/people/:personId/computer-steps",
      route("runComputerStep"),
      O.selfOnlyMw,
      async (c) => {
        const body = await O.readJsonObject(c);
        if (
          !body ||
          typeof body.botId !== "string" ||
          !body.botId ||
          !body.conversation
        ) {
          return O.problem(c, 400, "Name the Bot and send the conversation.", {
            code: "invalid_body",
          });
        }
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
            ) {
              return c.json(
                { outcome: "held", ...(result as Record<string, unknown>) },
                200,
              );
            }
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
      },
    );
}

export type ApprovalsPersonRulesRoutes = ReturnType<
  typeof createApprovalsPersonRulesRoutes
>;
