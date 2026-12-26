import { translateApprovalRules as translateApprovalRulesRequest } from "@/lib/api/domains/approvals";
import { once } from "@/lib/api/every-page";
import type {
  ApprovalRuleDraftProblem,
  ApprovalRuleDraftTranslation,
} from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import type { ApprovalRuleInput } from "@/lib/approvals";

export type RuleRowProblem = ApprovalRuleDraftProblem;
export type RuleRowsCheck =
  | { ok: true }
  | { ok: false; error: string; problems: RuleRowProblem[] };
export type ApprovalRuleTranslation = Omit<
  ApprovalRuleDraftTranslation,
  "rules" | "check"
> & { rules: ApprovalRuleInput[]; check: RuleRowsCheck };

/** Description in, rules out (writes nothing, caches nothing). */
export const translateApprovalRules = (
  text: string,
): Promise<ApprovalRuleTranslation> =>
  translateApprovalRulesRequest(organizationId(), { text }, once(), {
    fallback: "Couldn't write the rules. Try again, or add the rule by hand.",
  }) as Promise<ApprovalRuleTranslation>;
