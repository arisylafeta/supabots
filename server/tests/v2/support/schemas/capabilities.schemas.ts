import { z } from "zod";

/** Canonical Zod 4 wire schemas for Capabilities, Network Policies, Boundaries & Approvals. */

export const capabilitySchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  default: z.boolean(),
  organization: z.boolean().nullable(),
  roles: z.record(z.string(), z.boolean()),
  groups: z.record(z.string(), z.boolean()),
});

export const ListCapabilitiesResponse = z.object({
  capabilities: z.array(capabilitySchema),
  nextCursor: z.string().nullable(),
});

export const UpdateCapabilityResponse = capabilitySchema;

export const BatchUpdateCapabilitiesResponse = z.object({
  saved: z.array(z.record(z.string(), z.unknown())),
});

export const TranslateCapabilityChangesResponse = z
  .object({
    changes: z.array(z.record(z.string(), z.unknown())),
  })
  .passthrough();

export const PreviewCapabilityChangesResponse = z
  .object({
    people: z.array(z.record(z.string(), z.unknown())),
  })
  .passthrough();

export const GetPersonCapabilitiesResponse = z.object({
  capabilities: z.record(z.string(), z.boolean()),
  enforced: z.boolean(),
});

export const networkPolicySchema = z.object({
  id: z.string(),
  scopeKind: z.string(),
  scopeId: z.string(),
  mode: z.string(),
  rules: z.array(z.unknown()),
  locked: z.boolean(),
  updatedBy: z.string().nullable(),
  updatedAt: z.string(),
});

export const ListNetworkPoliciesResponse = z.object({
  networkPolicies: z.array(networkPolicySchema),
  nextCursor: z.string().nullable(),
});

export const ReplaceNetworkPolicyResponse = networkPolicySchema;
export const ReplayNetworkPolicyResponse = z.record(z.string(), z.unknown());

export const boundariesSchema = z.object({
  mode: z.string(),
  deny: z.array(z.unknown()),
  allow: z.array(z.unknown()),
  labels: z.record(z.string(), z.unknown()),
});

export const GetBoundariesResponse = boundariesSchema;
export const ReplayBoundariesResponse = z.record(z.string(), z.unknown());

export const ListApprovalsResponse = z.object({
  approvals: z.array(z.record(z.string(), z.unknown())),
  nextCursor: z.string().nullable(),
});

export const DecideApprovalResponse = z.record(z.string(), z.unknown());

export const ListQuestionsResponse = z.object({
  questions: z.array(z.unknown()),
  nextCursor: z.string().nullable(),
});

export const RespondToQuestionResponse = z.object({
  id: z.string(),
  continueHere: z.boolean(),
});

export const GetApprovalPreferencesResponse = z.object({
  enabled: z.boolean(),
  autoReview: z.boolean(),
  hostCommands: z.string(),
  effectiveHostCommands: z.string(),
});

export const personApprovalRuleSchema = z.object({
  id: z.string(),
  botId: z.string(),
  toolRef: z.string(),
  effect: z.string(),
  scope: z.string(),
  behaviour: z.string(),
  account: z.string().nullable(),
  kind: z.string().nullable(),
  createdAt: z.string(),
});

export const ListPersonApprovalRulesResponse = z.object({
  approvalRules: z.array(personApprovalRuleSchema),
  nextCursor: z.string().nullable(),
});

export const CreatePersonApprovalRuleResponse = personApprovalRuleSchema;

export const ListConversationGrantsResponse = z.object({
  conversationGrants: z.array(z.unknown()),
  nextCursor: z.string().nullable(),
});

export const GetApprovalModeResponse = z.object({
  asksEveryStep: z.boolean(),
});

export const RunComputerStepResponse = z.discriminatedUnion("outcome", [
  z.object({
    outcome: z.literal("waiting"),
    approvalId: z.string().optional(),
    reason: z.string(),
  }),
  z.object({ outcome: z.literal("held") }).passthrough(),
  z.object({ outcome: z.literal("done"), result: z.unknown() }),
]);

export const GetApprovalSettingsResponse = z
  .object({
    enforceAutoReview: z.boolean(),
    customRulesEnabled: z.boolean(),
    hostCommandsCap: z.string(),
    actionKinds: z.record(z.string(), z.unknown()),
  })
  .passthrough();

export const teamApprovalRuleSchema = z.object({
  id: z.string(),
  botId: z.string(),
  toolRef: z.string(),
  effect: z.string(),
  scope: z.string(),
  behaviour: z.string(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});

export const ListApprovalRulesResponse = z.object({
  approvalRules: z.array(teamApprovalRuleSchema),
  nextCursor: z.string().nullable(),
});

export const CreateApprovalRuleResponse = teamApprovalRuleSchema;

export const BatchCreateApprovalRulesResponse = z.object({
  rules: z.array(
    teamApprovalRuleSchema.extend({ revokedAt: z.string().nullable() }),
  ),
});

export const TranslateApprovalRulesResponse = z.record(z.string(), z.unknown());
export const ReplayApprovalRulesResponse = z.record(z.string(), z.unknown());
