import {
  mutationOptions,
  type QueryClient,
  queryOptions,
} from "@tanstack/react-query";
import {
  createApprovalRule as createOrganizationRule,
  createPersonApprovalRule,
  decideApproval as decideApprovalRequest,
  deleteConversationGrant,
  deleteApprovalRule as deleteOrganizationRule,
  deletePersonApprovalRule,
  dismissQuestion,
  getApprovalPreferences,
  getApprovalSettings,
  listApprovalRules,
  listApprovals,
  listConversationGrants,
  listPersonApprovalRules,
  listQuestions,
  respondToQuestion,
  updateApprovalPreferences,
  updateApprovalSettings,
  updateApprovalRule as updateOrganizationRule,
  updatePersonApprovalRule,
} from "@/lib/api/domains/approvals";
import { allPages, invMut, once } from "@/lib/api/every-page";
import type {
  ConversationGrant as ApiConversationGrant,
  Approval,
  ApprovalPreferences,
  ApprovalSettings,
  Question,
} from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { botLifecycleKeys } from "@/lib/bot-lifecycle/queries";

const ME = "me";

export type ApprovalDecision = NonNullable<Approval["decision"]>;
export type RuleBehaviour = "allow" | "pre_approved" | "ask" | "hand_off";
export type ActionKind = NonNullable<ApiConversationGrant["kind"]>;
export type ActionKindPolicy = "open" | "ask" | "hand_off";
export type ConversationGrant = ApiConversationGrant;
export type HostCommandPolicy = ApprovalPreferences["hostCommands"];
export type ApprovalRuleInput = {
  botId: string;
  toolRef: string;
  effect: string;
  scope: string;
  behaviour: RuleBehaviour;
};
export type ApprovalRuleRow = ApprovalRuleInput & {
  id: string;
  /** The one account at the app a saved rule is for, where the person holds several. */
  account?: string | null;
};
export const BEHAVIOUR_LABELS: Record<RuleBehaviour, string> = {
  allow: "Take action without asking",
  pre_approved: "Take action if pre-approved",
  ask: "Ask before taking action",
  hand_off: "Hand off to you",
};
export type ApprovalInboxData = {
  enabled: boolean;
  requests: (Omit<Approval, "result" | "consumedAt" | "completedAt"> & {
    decidedAt?: string | null;
    decision?: ApprovalDecision | null;
  })[];
  rules: ApprovalRuleRow[];
  teamRules: ApprovalRuleRow[];
  conversationGrants?: ConversationGrant[];
  preferences?: Omit<ApprovalPreferences, "effectiveHostCommands">;
  team?: Omit<ApprovalSettings, "actionKinds"> & {
    actionKinds?: Partial<Record<ActionKind, ActionKindPolicy>>;
  };
  hostCommands?: HostCommandPolicy;
  questions: (Omit<Question, "conversationBotId"> & {
    conversationBotId?: string;
  })[];
};

/** Answers the Bot never received (`left`), keyed by `toolCallId`. */
export function leftAnswers(
  inbox: ApprovalInboxData | undefined,
): ReadonlyMap<string, string> {
  const answers = new Map<string, string>();
  for (const request of inbox?.requests ?? [])
    if (request.left && request.action.toolCallId)
      answers.set(request.action.toolCallId, request.left.answer);
  return answers;
}

export const approvalInboxOptions = () =>
  queryOptions({
    queryKey: ["approvals"],
    queryFn: async ({ signal }): Promise<ApprovalInboxData> => {
      const org = organizationId();
      const options = {
        signal,
        fallback: "Your approvals could not be loaded.",
      };
      const [
        requests,
        questions,
        preferences,
        rules,
        conversationGrants,
        team,
        teamRules,
      ] = await Promise.all([
        allPages("approvals", (p) => listApprovals(org, ME, p, options)),
        allPages("questions", (p) => listQuestions(org, ME, p, options)),
        getApprovalPreferences(org, ME, options),
        allPages("approvalRules", (p) =>
          listPersonApprovalRules(org, ME, p, options),
        ),
        allPages("conversationGrants", (p) =>
          listConversationGrants(org, ME, p, options),
        ),
        getApprovalSettings(org, options),
        allPages("approvalRules", (p) => listApprovalRules(org, p, options)),
      ]);
      return {
        enabled: preferences.enabled,
        requests,
        rules,
        teamRules,
        conversationGrants,
        preferences: {
          enabled: preferences.enabled,
          autoReview: preferences.autoReview,
          hostCommands: preferences.hostCommands,
        },
        team,
        hostCommands: preferences.effectiveHostCommands,
        questions,
      };
    },
    refetchInterval: 10_000,
  });

export const decideApproval = (id: string, decision: ApprovalDecision) =>
  decideApprovalRequest(organizationId(), ME, id, { decision }, once(), {
    fallback: "Your decision could not be saved.",
  });
export const revokeConversationGrant = (id: string) =>
  deleteConversationGrant(organizationId(), ME, id, once(), {
    fallback: "Couldn't turn that off. Try again.",
  });
export const revokeApprovalRule = (id: string) =>
  deletePersonApprovalRule(organizationId(), ME, id, once(), {
    fallback: "The permission could not be revoked.",
  });
export const setApprovalPreferences = (input: {
  enabled?: boolean;
  autoReview?: boolean;
  hostCommands?: HostCommandPolicy;
}) =>
  updateApprovalPreferences(organizationId(), ME, input, once(), {
    fallback: "Your approval preference could not be saved.",
  });
export const createApprovalRule = (input: ApprovalRuleInput) =>
  createPersonApprovalRule(organizationId(), ME, input, once(), {
    fallback: "The rule could not be saved.",
  });
export const setTeamApprovalSettings = (input: {
  enforceAutoReview?: boolean;
  customRulesEnabled?: boolean;
  hostCommandsCap?: HostCommandPolicy;
  actionKinds?: Partial<Record<ActionKind, ActionKindPolicy>>;
}) =>
  updateApprovalSettings(organizationId(), input, once(), {
    fallback: "The organization setting could not be saved.",
  });
export const createTeamApprovalRule = (input: ApprovalRuleInput) =>
  createOrganizationRule(organizationId(), input, once(), {
    fallback: "The organization rule could not be saved.",
  });
export const revokeTeamApprovalRule = (id: string) =>
  deleteOrganizationRule(organizationId(), id, once(), {
    fallback: "The organization rule could not be removed.",
  });
export const answerPersonQuestion = async (
  id: string,
  response: string,
  inConversation = false,
) =>
  (
    await respondToQuestion(
      organizationId(),
      ME,
      id,
      inConversation ? { response, inConversation } : { response },
      once(),
      { fallback: "Your answer could not be saved." },
    )
  ).continueHere === true;
export const dismissPersonQuestion = (id: string) =>
  dismissQuestion(organizationId(), ME, id, once(), {
    fallback: "Couldn't dismiss that question.",
  });
export const updateApprovalRule = (
  id: string,
  input: Partial<ApprovalRuleInput>,
) =>
  updatePersonApprovalRule(organizationId(), ME, id, input, once(), {
    fallback: "The rule could not be changed.",
  });
export const updateTeamApprovalRule = (
  id: string,
  input: Partial<ApprovalRuleInput>,
) =>
  updateOrganizationRule(organizationId(), id, input, once(), {
    fallback: "The organization rule could not be changed.",
  });

export const approvalsKey = ["approvals"] as const;
const mut = <V, R>(qc: QueryClient, fn: (v: V) => Promise<R>) =>
  invMut(qc, [approvalsKey], fn, "settled");

export const approvalPreferencesMutationOptions = (qc: QueryClient) =>
  mut(qc, setApprovalPreferences);
export const createApprovalRuleMutationOptions = (qc: QueryClient) =>
  mut(qc, createApprovalRule);
export const updateApprovalRuleMutationOptions = (qc: QueryClient) =>
  mut(qc, ({ id, behaviour }: { id: string; behaviour: RuleBehaviour }) =>
    updateApprovalRule(id, { behaviour }),
  );
export const revokeConversationGrantMutationOptions = (qc: QueryClient) =>
  mut(qc, revokeConversationGrant);
export const revokeApprovalRuleMutationOptions = (qc: QueryClient) =>
  mut(qc, revokeApprovalRule);
export const teamApprovalSettingsMutationOptions = (qc: QueryClient) =>
  mut(qc, setTeamApprovalSettings);
export const createTeamApprovalRuleMutationOptions = (qc: QueryClient) =>
  mut(qc, createTeamApprovalRule);
export const updateTeamApprovalRuleMutationOptions = (qc: QueryClient) =>
  mut(qc, ({ id, behaviour }: { id: string; behaviour: RuleBehaviour }) =>
    updateTeamApprovalRule(id, { behaviour }),
  );
export const revokeTeamApprovalRuleMutationOptions = (qc: QueryClient) =>
  mut(qc, revokeTeamApprovalRule);

export const decideApprovalMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [botLifecycleKeys.attention, approvalsKey],
    ({ id, choice }: { id: string; choice: ApprovalDecision }) =>
      decideApproval(id, choice),
  );

export const answerPersonQuestionMutationOptions = (qc: QueryClient) =>
  mutationOptions({
    mutationFn: ({
      id,
      response,
      inConversation,
    }: {
      id: string;
      response: string;
      inConversation?: boolean;
    }) => answerPersonQuestion(id, response, inConversation),
    onSuccess: (_continueHere, { id }) => {
      qc.setQueryData<ApprovalInboxData>(approvalsKey, (inbox) =>
        inbox
          ? { ...inbox, questions: inbox.questions.filter((q) => q.id !== id) }
          : inbox,
      );
      void qc.invalidateQueries({ queryKey: botLifecycleKeys.attention });
      return qc.invalidateQueries({ queryKey: approvalsKey });
    },
  });

export const dismissPersonQuestionMutationOptions = (qc: QueryClient) =>
  mutationOptions({
    mutationFn: ({ id }: { id: string }) => dismissPersonQuestion(id),
    onSuccess: () => qc.invalidateQueries(),
  });

/** Whether a rule's Bot pattern covers `agentId` (`*` matches any run of characters). */
export function ruleCoversBot(pattern: string, agentId: string): boolean {
  if (pattern === "*") return true;
  const source = pattern
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${source}$`, "s").test(agentId);
}
