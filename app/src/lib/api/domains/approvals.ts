import * as H from "../hc-client";
import type * as M from "../models";

const P = "/people";
const R = "/approval-rules";

export const batchCreateApprovalRules = H.p0<
  { rules: M.ApprovalRuleDraftRow[]; authoring?: M.ApprovalRuleDraftAuthoring },
  { rules: M.ApprovalRuleDraftSavedRule[] }
>(`${R}/batch-create`);
export const createApprovalRule = H.p0<M.ApprovalRuleInput, M.ApprovalRule>(R);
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
export const deleteApprovalRule = H.d1(R);
export const deleteConversationGrant = H.d2(P, "/conversation-grants");
export const deletePersonApprovalRule = H.d2(P, R);
export const dismissQuestion = H.x2(P, "/questions", "/dismiss");
export const getApprovalPreferences = H.g1<M.ApprovalPreferences>(
  P,
  "/approval-preferences",
);
export const getApprovalSettings =
  H.g0<M.ApprovalSettings>("/approval-settings");
export const listApprovalRules = H.q0<H.Pg<"approvalRules", M.ApprovalRule>>(R);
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
export const replayApprovalRules = H.p0<
  { rules: M.ApprovalRuleDraftRow[]; limit?: number },
  {
    check: M.ApprovalRuleDraftCheck;
    warning: string | null;
    report: M.ApprovalRuleDraftReplayReport;
  }
>(`${R}/replay`);
export const respondToQuestion = H.p2<
  { response: string; inConversation?: boolean },
  { id: string; continueHere: boolean }
>(P, "/questions", "/respond");
export const translateApprovalRules = H.p0<
  H.Wr<"text", string>,
  M.ApprovalRuleDraftTranslation
>(`${R}/translate`);
export const updateApprovalPreferences = H.k1<
  {
    enabled?: boolean;
    autoReview?: boolean;
    hostCommands?: "ask" | "allow" | "never";
  },
  M.ApprovalPreferences
>(P, "/approval-preferences");
export const updateApprovalRule = H.k1<M.ApprovalRuleChange, M.ApprovalRule>(R);
export const updateApprovalSettings = H.k0<
  M.UpdateApprovalSettingsRequest,
  M.ApprovalSettings
>("/approval-settings");
export const updatePersonApprovalRule = H.k2<
  M.ApprovalRuleChange,
  M.PersonApprovalRule
>(P, R);
