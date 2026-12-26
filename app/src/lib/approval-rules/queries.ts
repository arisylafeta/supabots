import { queryOptions } from "@tanstack/react-query";
import { replayApprovalRules } from "@/lib/api/domains/approvals";
import { once } from "@/lib/api/every-page";
import type {
  ApprovalRuleDraftReplayChange,
  ApprovalRuleDraftReplayReport,
} from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import type { ApprovalRuleInput } from "@/lib/approvals";
import type { RuleRowsCheck } from "./translate";

export type BacktestChange = ApprovalRuleDraftReplayChange;
export type ApprovalBacktest = ApprovalRuleDraftReplayReport;
export type ApprovalRulesPreview = {
  check: RuleRowsCheck;
  warning: string | null;
  report: ApprovalBacktest;
};

export const approvalRuleKeys = {
  all: ["approval-rules"] as const,
  backtest: (rules: readonly ApprovalRuleInput[]) =>
    ["approval-rules", "backtest", { rules }] as const,
};

/** Dry-run candidate approval rules against recent approval history. Writes nothing. */
export const approvalRulesBacktestQueryOptions = (
  rules: readonly ApprovalRuleInput[],
) =>
  queryOptions({
    queryKey: approvalRuleKeys.backtest(rules),
    queryFn: ({ signal }): Promise<ApprovalRulesPreview> =>
      replayApprovalRules(organizationId(), { rules: [...rules] }, once(), {
        signal,
        fallback: "The rules could not be tested against history.",
      }) as Promise<ApprovalRulesPreview>,
    retry: false,
  });
