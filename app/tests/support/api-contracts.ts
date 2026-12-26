import { z } from "zod";

const isoDt = z.iso.datetime({ offset: true });
const nextCursor = z.string().max(1024).nullable();

const AvatarDesignSchema = z.object({
  shape: z.enum([
    "squircle",
    "dome",
    "hexagon",
    "diamond",
    "cloud",
    "circle",
    "galet",
    "triangle",
    "goutte",
    "capsule",
    "star",
    "clover",
    "x-mark",
    "candle",
  ]),
  color: z.enum([
    "cream",
    "mint",
    "apricot",
    "lilac",
    "sky",
    "butter",
    "coral",
    "ink",
    "bull",
    "bear",
    "cobalt",
    "amber",
    "magenta",
    "violet",
    "teal",
    "slate",
  ]),
  finish: z.enum(["matte-3d", "flat"]),
  eyewear: z.enum([
    "none",
    "shades",
    "round-glasses",
    "square-glasses",
    "visor",
    "dollar-glasses",
  ]),
  topper: z.enum([
    "none",
    "beanie",
    "crown",
    "halo",
    "sprout",
    "headphones",
    "tuft",
    "antenna",
  ]),
});

export const BotSchema = z.object({
  id: z.string(),
  name: z.string(),
  title: z.string(),
  roleDescription: z.string(),
  avatarSeed: z.string(),
  avatarDesign: z.union([AvatarDesignSchema, z.null()]).optional(),
  visibility: z.enum(["public", "private"]),
  hidden: z.boolean(),
  pinned: z.boolean(),
  systemOwned: z.boolean(),
  packageBotId: z.string().nullish(),
  endpoint: z.string().nullable(),
  hasAuth: z.boolean(),
  hasCallbackToken: z.boolean(),
  isolated: z.boolean(),
  instructions: z.string().optional(),
  framework: z.string().optional(),
  canManage: z.boolean(),
  mine: z.boolean(),
  withheld: z.boolean().optional(),
  assignedToMe: z.boolean(),
  builtIn: z.boolean(),
  runsOnOpenBotModel: z.boolean(),
  keyFromOpenBot: z.boolean(),
  isolationActive: z.boolean(),
  isolationOffReason: z
    .union([z.literal("admin"), z.literal("deployment"), z.literal(null)])
    .nullable(),
});

export const CreateBotResponse = z.object({ bot: BotSchema });
export const GetBotResponse = z.object({ bot: BotSchema });
export const ListBotsResponse = z.object({
  bots: z.array(BotSchema),
  nextCursor,
});
const SharedAppSummary = z.object({ serverId: z.string(), title: z.string() });
export const UpdateBotResponse = z.object({
  bot: BotSchema,
  sharedApps: z
    .object({
      approved: z.array(SharedAppSummary),
      needsApproval: z.array(SharedAppSummary),
    })
    .optional(),
});

const AiProviderEnum = z.enum([
  "openai",
  "anthropic",
  "google",
  "xai",
  "unbiased",
  "openai-compatible",
]);
const AiLoginEnum = z.enum(["plan", "api-key", "endpoint", "oauth"]);

export const GetAiConnectionResponse = z.object({
  provider: z.union([AiProviderEnum, z.null()]),
  login: z.union([AiLoginEnum, z.null()]),
  model: z.string().nullable(),
  endpointHost: z.string().nullable(),
  keySet: z.boolean(),
  ready: z.boolean(),
  source: z.enum(["stored", "environment", "none"]),
  editable: z.boolean(),
  saved: z.array(
    z.object({
      provider: AiProviderEnum,
      login: AiLoginEnum,
      endpointHost: z.string().nullable(),
    }),
  ),
  changedAt: isoDt.nullable(),
});

export const ReplaceAiConnectionBody = z.object({
  provider: AiProviderEnum,
  login: AiLoginEnum,
  apiKey: z.string().min(1).max(2048).optional(),
  useSavedKey: z.boolean().optional(),
  baseUrl: z.url().max(2048).optional(),
  model: z.string().min(1).max(256).optional(),
});

export const ListNetworkPoliciesResponse = z.object({
  networkPolicies: z.array(
    z.object({
      id: z.string(),
      scopeKind: z.string(),
      scopeId: z.string(),
      mode: z.enum(["allow_all", "defaults_plus_allowlist", "allowlist_only"]),
      rules: z.array(
        z.object({
          type: z.enum(["domain", "cidr"]),
          value: z.string().min(1).max(255),
          ports: z.string().max(128).optional(),
        }),
      ),
      locked: z.boolean(),
      updatedBy: z.string().nullable(),
      updatedAt: isoDt,
    }),
  ),
  nextCursor,
});

export const GetPersonResponse = z.object({
  person: z.object({
    id: z.string(),
    email: z.string(),
    name: z.string().nullable(),
    image: z.string().nullable(),
    role: z.string(),
    needsName: z.boolean(),
    onboarding: z.union([
      z.object({ step: z.int().min(0).max(10), completedAt: isoDt.nullable() }),
      z.null(),
    ]),
    providers: z.array(z.string()),
    lastSignedInAt: isoDt.nullable(),
    revoked: z.boolean(),
    configuredAdmin: z.boolean(),
  }),
  openbotVersion: z.string().nullable(),
});

export const ListRoutineRunsResponse = z.object({
  runs: z.array(
    z.object({
      id: z.string(),
      status: z.string(),
      startedAt: isoDt,
      finishedAt: isoDt.nullable(),
      error: z.string().nullable(),
      source: z.enum(["schedule", "run_now", "trigger"]),
    }),
  ),
  nextCursor,
});

export const GetTaskResponse = z.object({
  task: z.object({
    id: z.string(),
    botId: z.string(),
    agent: z.object({ id: z.string(), name: z.string() }).nullish(),
    conversationId: z.string(),
    threadId: z.string().nullable(),
    title: z.string(),
    why: z.string().nullable(),
    origin: z.enum(["check_in", "delegated"]),
    suggestionId: z.string().nullable(),
    sourceApp: z.string().nullable(),
    sourceLink: z.string().nullable(),
    originConversationId: z.string().nullable(),
    status: z.string(),
    failure: z.string().nullable(),
    failedAt: isoDt.nullable(),
    stoppedAt: isoDt.nullish(),
    canTryAgain: z.boolean().optional(),
    workingSince: isoDt.nullish(),
    tryingAgainAt: isoDt.nullish(),
    lastActivityAt: isoDt.optional(),
    next: z.string().nullable(),
    resolvedAt: isoDt.nullable(),
    steer: z
      .union([z.object({ text: z.string(), at: isoDt }), z.null()])
      .optional(),
    createdAt: isoDt,
    updatedAt: isoDt,
  }),
});

const ActionKindEnum = z.enum([
  "deleting",
  "sending",
  "sharing",
  "publishing",
  "payments",
  "credentials",
  "security_settings",
]);
const ApprovalItem = z.object({
  id: z.string().min(1),
  status: z.string(),
  decision: z
    .enum(["allow_once", "allow_conversation", "allow_always", "deny", "handled"])
    .nullable(),
  result: z.object({ error: z.string().optional() }).nullable(),
  createdAt: isoDt,
  decidedAt: isoDt.nullable(),
  consumedAt: isoDt.nullable(),
  completedAt: isoDt.nullable(),
  left: z
    .object({ done: z.boolean(), message: z.string(), answer: z.string() })
    .optional(),
  action: z.object({
    botId: z.string(),
    toolRef: z.string(),
    effect: z.string(),
    scope: z.string(),
    threadId: z.string(),
    toolCallId: z.string().optional(),
    args: z.unknown().optional(),
    target: z.unknown().optional(),
    account: z.string().optional(),
    policy: z
      .object({
        behaviour: z.enum(["allow", "ask", "hand_off", "deny"]),
        source: z.string().min(1),
        reason: z.string(),
        kind: ActionKindEnum.optional(),
        closed: z.boolean().optional(),
      })
      .optional(),
  }),
});
const PersonApprovalRule = z.object({
  id: z.string().min(1),
  botId: z.string(),
  toolRef: z.string(),
  effect: z.string(),
  scope: z.string(),
  behaviour: z.enum(["allow", "pre_approved", "ask", "hand_off"]),
  account: z.string().nullable(),
  kind: ActionKindEnum.nullable(),
  createdAt: isoDt,
});
const OrgApprovalRule = z.object({
  id: z.string().min(1),
  botId: z.string(),
  toolRef: z.string(),
  effect: z.string(),
  scope: z.string(),
  behaviour: z.enum(["allow", "pre_approved", "ask", "hand_off"]),
  createdBy: z.string().nullable(),
  createdAt: isoDt,
});
const ApprovalPreferences = z.object({
  enabled: z.boolean(),
  autoReview: z.boolean(),
  hostCommands: z.enum(["ask", "allow", "never"]),
  effectiveHostCommands: z.enum(["ask", "allow", "never"]),
});
const ActionKindFloor = z.enum(["open", "ask", "hand_off"]).optional();
const ApprovalSettings = z.object({
  enforceAutoReview: z.boolean(),
  customRulesEnabled: z.boolean(),
  hostCommandsCap: z.enum(["ask", "allow", "never"]),
  actionKinds: z.object({
    deleting: ActionKindFloor,
    sending: ActionKindFloor,
    sharing: ActionKindFloor,
    publishing: ActionKindFloor,
    payments: ActionKindFloor,
    credentials: ActionKindFloor,
    security_settings: ActionKindFloor,
  }),
});

export const approvalContracts = {
  ListApprovalsResponse: z.object({
    approvals: z.array(ApprovalItem),
    nextCursor,
  }),
  DecideApprovalResponse: ApprovalItem,
  ListQuestionsResponse: z.object({
    questions: z.array(
      z.object({
        id: z.string().min(1),
        botId: z.string(),
        conversationBotId: z.string(),
        threadId: z.string(),
        channelId: z.string().optional(),
        question: z.string(),
        why: z.string().optional(),
        parts: z
          .array(
            z.object({
              header: z.string(),
              question: z.string(),
              options: z.array(z.string()).optional(),
            }),
          )
          .optional(),
        createdAt: isoDt,
      }),
    ),
    nextCursor,
  }),
  RespondToQuestionResponse: z.object({
    id: z.string().min(1),
    continueHere: z.boolean(),
  }),
  GetApprovalPreferencesResponse: ApprovalPreferences,
  UpdateApprovalPreferencesResponse: ApprovalPreferences,
  ListPersonApprovalRulesResponse: z.object({
    approvalRules: z.array(PersonApprovalRule),
    nextCursor,
  }),
  CreatePersonApprovalRuleResponse: PersonApprovalRule,
  UpdatePersonApprovalRuleResponse: PersonApprovalRule,
  ListConversationGrantsResponse: z.object({
    conversationGrants: z.array(
      z.object({
        id: z.string().min(1),
        threadId: z.string(),
        botId: z.string(),
        toolRef: z.string(),
        effect: z.string(),
        scope: z.string(),
        account: z.string().optional(),
        kind: ActionKindEnum.optional(),
        createdAt: isoDt,
      }),
    ),
    nextCursor,
  }),
  GetApprovalModeResponse: z.object({ asksEveryStep: z.boolean() }),
  RunComputerStepResponse: z.union([
    z.object({ outcome: z.enum(["done"]), result: z.unknown().optional() }),
    z.object({
      outcome: z.enum(["waiting"]),
      approvalId: z.string().optional(),
      reason: z.string(),
    }),
    z.object({
      outcome: z.enum(["held"]),
      error: z.string(),
      humanHasControl: z.literal(true),
      requestId: z.string().optional(),
      handoff: z
        .object({
          id: z.string(),
          toolCallId: z.string().optional(),
          reason: z.string(),
          source: z.string(),
          status: z.string(),
          createdAt: z.string(),
          updatedAt: z.string(),
          expiresAt: z.string().optional(),
          finishedAt: z.string().optional(),
          interruption: z.string().optional(),
          url: z.string().optional(),
          keepsPage: z.boolean().optional(),
        })
        .optional(),
    }),
  ]),
};

export const approvalRuleContracts = {
  GetApprovalSettingsResponse: ApprovalSettings,
  UpdateApprovalSettingsResponse: ApprovalSettings,
  ListApprovalRulesResponse: z.object({
    approvalRules: z.array(OrgApprovalRule),
    nextCursor,
  }),
  CreateApprovalRuleResponse: OrgApprovalRule,
  UpdateApprovalRuleResponse: OrgApprovalRule,
};

export { learningContracts, memoryContracts } from "./learning-contracts";
