import type { ApprovalsOrgRoutes } from "@server-routes/approvals-org.routes";
import * as H from "../hc-client";
import type * as M from "../models";

const A = H.hcFactory((b, i) => H.hc<ApprovalsOrgRoutes>(b, i));
const P = "/people";
const R = "/approval-rules";

export const getApprovalSettings = A.g0((c) => c["approval-settings"].$get());
export const updateApprovalSettings = A.b0(
  (c, json: M.UpdateApprovalSettingsRequest, o) =>
    c["approval-settings"].$patch({ json }, o),
);
export const listApprovalRules = A.q0((c, query) =>
  c["approval-rules"].$get({ query }),
);
export const createApprovalRule = A.b0((c, json: M.ApprovalRuleInput, o) =>
  c["approval-rules"].$post({ json }, o),
);
export const updateApprovalRule = A.b1(
  (c, approvalRuleId, json: M.ApprovalRuleChange, o) =>
    c["approval-rules"][":approvalRuleId"].$patch(
      { param: { approvalRuleId }, json },
      o,
    ),
);
export const deleteApprovalRule = A.a1((c, approvalRuleId, o) =>
  c["approval-rules"][":approvalRuleId"].$delete(
    { param: { approvalRuleId } },
    o,
  ),
);
export const translateApprovalRules = A.asB0<
  H.Wr<"text", string>,
  M.ApprovalRuleDraftTranslation
>((c, json, o) => c["approval-rules"].translate.$post({ json }, o));
export const replayApprovalRules = A.asB0<
  { rules: M.ApprovalRuleDraftRow[]; limit?: number },
  {
    check: M.ApprovalRuleDraftCheck;
    warning: string | null;
    report: M.ApprovalRuleDraftReplayReport;
  }
>((c, json, o) => c["approval-rules"].replay.$post({ json }, o));
export const batchCreateApprovalRules = A.asB0<
  {
    rules: M.ApprovalRuleDraftRow[];
    authoring?: M.ApprovalRuleDraftAuthoring;
  },
  { rules: M.ApprovalRuleDraftSavedRule[] }
>((c, json, o) => c["approval-rules"]["batch-create"].$post({ json }, o));

export const createPersonApprovalRule = H.p1<
  M.ApprovalRuleInput,
  M.PersonApprovalRule
>(P, R);
export const decideApproval = H.p2<
  {
    decision:
      | "allow_once"
      | "allow_conversation"
      | "allow_always"
      | "deny"
      | "handled";
  },
  M.Approval
>(P, "/approvals", "/decide");
export const deleteConversationGrant = H.d2(P, "/conversation-grants");
export const deletePersonApprovalRule = H.d2(P, R);
export const dismissQuestion = H.x2(P, "/questions", "/dismiss");
export const getApprovalPreferences = H.g1<M.ApprovalPreferences>(
  P,
  "/approval-preferences",
);
export const listApprovals = H.q1<H.Pg<"approvals", M.Approval>>(
  P,
  "/approvals",
);
export const listConversationGrants = H.q1<
  H.Pg<"conversationGrants", M.ConversationGrant>
>(P, "/conversation-grants");
export const listPersonApprovalRules = H.q1<
  H.Pg<"approvalRules", M.PersonApprovalRule>
>(P, R);
export const listQuestions = H.q1<H.Pg<"questions", M.Question>>(
  P,
  "/questions",
);
export const respondToQuestion = H.p2<
  { response: string; inConversation?: boolean },
  { id: string; continueHere: boolean }
>(P, "/questions", "/respond");
export const updateApprovalPreferences = H.k1<
  {
    enabled?: boolean;
    autoReview?: boolean;
    hostCommands?: "ask" | "allow" | "never";
  },
  M.ApprovalPreferences
>(P, "/approval-preferences");
export const updatePersonApprovalRule = H.k2<
  M.ApprovalRuleChange,
  M.PersonApprovalRule
>(P, R);
