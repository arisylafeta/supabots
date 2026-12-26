import type { QueryClient } from "@tanstack/react-query";
import { batchCreateApprovalRules } from "@/lib/api/domains/approvals";
import { invMut, once } from "@/lib/api/every-page";
import type { ApprovalRuleDraftAuthoring } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { type ApprovalRuleInput, approvalsKey } from "@/lib/approvals";
import { approvalRuleKeys } from "./queries";

const FALLBACK = "The organization rules could not be saved.";

/** Where saved rules came from: the sentence the model wrote them from. */
export type ApprovalRuleAuthoring = ApprovalRuleDraftAuthoring;

/**
 * Several team rules in one save, with the sentence they were written from. The server refuses them,
 * saying what is wrong, unless every rule checks, and records the save once with the rules before
 * and after.
 */
export const saveTeamRulesMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [approvalsKey, approvalRuleKeys.all],
    (v: { rules: ApprovalRuleInput[]; authoring?: ApprovalRuleAuthoring }) =>
      batchCreateApprovalRules(organizationId(), v, once(), {
        fallback: FALLBACK,
      }),
  );
