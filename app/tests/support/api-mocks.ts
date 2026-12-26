import {
  type DefaultBodyType,
  HttpResponse,
  type HttpResponseResolver,
  http,
  type RequestHandlerOptions,
} from "msw";
import type {
  AppTeamGrants,
  AppTeamGrantsInput,
  BotAttentionPage,
  BotPage,
  BotResponse,
  Capability,
  CapabilityPage,
  CreateBotRequest,
  GetPersonResponse,
  NetworkPolicy,
  NetworkPolicyCandidate,
  NetworkPolicyInput,
  NetworkPolicyPage,
  NetworkReplayReport,
  OrganizationSettings,
  RoutineRunPage,
  SkillTeamGrants,
  SkillTeamGrantsInput,
  TaskResponse,
  TeamPage,
  UpdateBotRequest,
  UpdateBotResponse,
  UpdateCapabilityRequest,
} from "@/lib/api/models";

type Override<
  TResp,
  TParams extends Record<string, string>,
  TBody extends DefaultBodyType = never,
> =
  | TResp
  | ((
      info: Parameters<HttpResponseResolver<TParams, TBody>>[0],
    ) => Promise<TResp> | TResp);

function jsonHandler<
  TResp,
  TParams extends Record<string, string>,
  TBody extends DefaultBodyType = never,
>(
  method: "get" | "post" | "put" | "patch",
  path: string,
  fallback: () => TResp,
  status = 200,
) {
  return (
    override?: Override<TResp, TParams, TBody>,
    options?: RequestHandlerOptions,
  ) =>
    http[method]<TParams, TBody>(
      path,
      async (info) => {
        const body =
          override === undefined
            ? fallback()
            : typeof override === "function"
              ? await (override as (i: typeof info) => Promise<TResp> | TResp)(
                  info,
                )
              : override;
        return new HttpResponse(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        });
      },
      options,
    );
}

function noContentHandler<TParams extends Record<string, string>>(
  path: string,
) {
  return (
    override?:
      | void
      | ((
          info: Parameters<HttpResponseResolver<TParams>>[0],
        ) => Promise<void> | void),
    options?: RequestHandlerOptions,
  ) =>
    http.delete<TParams>(
      path,
      async (info) => {
        if (typeof override === "function") await override(info);
        return new HttpResponse(null, { status: 204 });
      },
      options,
    );
}

export const AI_CONNECTION_KEY_REFUSED_EXAMPLE = {
  type: "https://open.bot/errors/ai-connection-refused",
  title: "OpenBot couldn't use that connection.",
  status: 422,
  detail: "Anthropic didn't accept that key. Check it and paste it again.",
  code: "AI_CONNECTION_KEY_REFUSED",
  category: "validation",
  retryable: false,
  requestId: "req_example",
  traceId: "trace_example",
} as const;

const GENERAL_ASSISTANT_BOT = {
  id: "general-assistant",
  name: "General Assistant",
  title: "Everyday Work",
  roleDescription:
    "Help with everyday work using clear, concise, and accurate answers.",
  avatarSeed: "general-assistant",
  visibility: "public" as const,
  hidden: false,
  pinned: false,
  systemOwned: true,
  endpoint: null,
  hasAuth: false,
  hasCallbackToken: false,
  isolated: false,
  framework: "OpenBot",
  canManage: false,
  mine: false,
  assignedToMe: false,
  builtIn: false,
  runsOnOpenBotModel: true,
  keyFromOpenBot: false,
  isolationActive: false,
  isolationOffReason: null,
};

const EXPENSE_REVIEW_BOT = {
  id: "agent_9b1c6f0e-7f0e-4c1e-9d55-2f4a8c1b6e21",
  name: "Expense Review",
  title: "Finance Operations",
  roleDescription:
    "Review receipts, categorize expenses, and prepare reimbursement reports.",
  avatarSeed: "agent_9b1c6f0e-7f0e-4c1e-9d55-2f4a8c1b6e21",
  visibility: "private" as const,
  hidden: false,
  pinned: false,
  systemOwned: false,
  endpoint: null,
  hasAuth: false,
  hasCallbackToken: false,
  isolated: false,
  framework: "OpenBot",
  canManage: true,
  mine: true,
  assignedToMe: false,
  builtIn: false,
  runsOnOpenBotModel: true,
  keyFromOpenBot: false,
  isolationActive: false,
  isolationOffReason: null,
};

export const getListBotsResponseMock = (): BotPage => ({
  bots: [{ ...GENERAL_ASSISTANT_BOT }],
  nextCursor: null,
});
export const getCreateBotResponseMock = (): BotResponse => ({
  bot: { ...EXPENSE_REVIEW_BOT },
});
export const getGetBotResponseMock = (): BotResponse => ({
  bot: { ...GENERAL_ASSISTANT_BOT },
});
export const getUpdateBotResponseMock = (): UpdateBotResponse => ({
  bot: { ...EXPENSE_REVIEW_BOT },
});
export const getListBotAttentionResponseMock = (): BotAttentionPage => ({
  attention: [
    {
      botId: "agent_9b1c6f0e-7f0e-4c1e-9d55-2f4a8c1b6e21",
      name: "Expense Review",
      questions: 1,
      approvals: 0,
      handoffs: 0,
      unread: 2,
      paused: false,
      notify: "all",
      items: 0,
      tasks: { needsInput: 0, ready: 1, failed: 0 },
      waitingIn: "chn_2b7d",
    },
  ],
  lastPingId: "ping_0c4f",
  nextCursor: null,
});

const ORG = "*/api/v2/organizations/:organizationId";

export const getListBotsMockHandler = jsonHandler<
  BotPage,
  { organizationId: string }
>("get", `${ORG}/bots`, getListBotsResponseMock);
export const getCreateBotMockHandler = jsonHandler<
  BotResponse,
  { organizationId: string },
  CreateBotRequest
>("post", `${ORG}/bots`, getCreateBotResponseMock, 201);
export const getGetBotMockHandler = jsonHandler<
  BotResponse,
  { organizationId: string; botId: string }
>("get", `${ORG}/bots/:botId`, getGetBotResponseMock);
export const getUpdateBotMockHandler = jsonHandler<
  UpdateBotResponse,
  { organizationId: string; botId: string },
  UpdateBotRequest
>("patch", `${ORG}/bots/:botId`, getUpdateBotResponseMock);
export const getDeleteBotMockHandler = noContentHandler<{
  organizationId: string;
  botId: string;
}>(`${ORG}/bots/:botId`);
export const getListBotAttentionMockHandler = jsonHandler<
  BotAttentionPage,
  { organizationId: string }
>("get", `${ORG}/people/me/bot-attention`, getListBotAttentionResponseMock);

export const getBotsMock = () => [
  getListBotsMockHandler(),
  getCreateBotMockHandler(),
  getGetBotMockHandler(),
  getUpdateBotMockHandler(),
  getDeleteBotMockHandler(),
  getListBotAttentionMockHandler(),
];

export const getListCapabilitiesResponseMock = (): CapabilityPage => ({
  capabilities: [
    {
      id: "passwordManager",
      title: "Password manager",
      description:
        "People may save logins and hand sign-ins to a Bot's browser.",
      default: true,
      organization: null,
      roles: { member: false },
      groups: { Finance: true },
    },
  ],
  nextCursor: null,
});
export const getUpdateCapabilityResponseMock = (): Capability => ({
  id: "passwordManager",
  title: "Password manager",
  description: "People may save logins and hand sign-ins to a Bot's browser.",
  default: true,
  organization: null,
  roles: { member: false },
  groups: {},
});
export const getListCapabilitiesMockHandler = jsonHandler<
  CapabilityPage,
  { organizationId: string }
>("get", `${ORG}/capabilities`, getListCapabilitiesResponseMock);
export const getUpdateCapabilityMockHandler = jsonHandler<
  Capability,
  { organizationId: string; capabilityId: string },
  UpdateCapabilityRequest
>("patch", `${ORG}/capabilities/:capabilityId`, getUpdateCapabilityResponseMock);

export const getListNetworkPoliciesResponseMock = (): NetworkPolicyPage => ({
  networkPolicies: [
    {
      id: "organization",
      scopeKind: "organization",
      scopeId: "",
      mode: "defaults_plus_allowlist",
      rules: [
        { type: "domain", value: "salesforce.com" },
        { type: "cidr", value: "10.20.0.0/16", ports: "443" },
      ],
      locked: false,
      updatedBy: "dana.whitfield@acme.com",
      updatedAt: "2026-11-14T09:00:00.000Z",
    },
  ],
  nextCursor: null,
});
export const getReplaceNetworkPolicyResponseMock = (): NetworkPolicy => ({
  id: "organization",
  scopeKind: "organization",
  scopeId: "",
  mode: "allowlist_only",
  rules: [{ type: "domain", value: "salesforce.com" }],
  locked: false,
  updatedBy: "dana.whitfield@acme.com",
  updatedAt: "2026-11-14T09:00:00.000Z",
});
export const getReplayNetworkPolicyResponseMock = (): NetworkReplayReport => ({
  scanned: 120,
  covered: 120,
  wouldBlock: 3,
  wouldAllow: 0,
  undecided: 0,
  unchanged: 117,
  hosts: [
    {
      host: "news.example",
      change: "block",
      visits: 3,
      bots: ["research-assistant"],
      lastVisit: "2026-11-13T17:20:00.000Z",
    },
  ],
  sites: 1,
});
export const getListNetworkPoliciesMockHandler = jsonHandler<
  NetworkPolicyPage,
  { organizationId: string }
>("get", `${ORG}/network-policies`, getListNetworkPoliciesResponseMock);
export const getReplaceNetworkPolicyMockHandler = jsonHandler<
  NetworkPolicy,
  { organizationId: string; networkPolicyId: string },
  NetworkPolicyInput
>(
  "put",
  `${ORG}/network-policies/:networkPolicyId`,
  getReplaceNetworkPolicyResponseMock,
);
export const getDeleteNetworkPolicyMockHandler = noContentHandler<{
  organizationId: string;
  networkPolicyId: string;
}>(`${ORG}/network-policies/:networkPolicyId`);
export const getReplayNetworkPolicyMockHandler = jsonHandler<
  NetworkReplayReport,
  { organizationId: string },
  NetworkPolicyCandidate
>("post", `${ORG}/network-policies/replay`, getReplayNetworkPolicyResponseMock);

export const getGetOrganizationSettingsResponseMock =
  (): OrganizationSettings => ({
    ssoRequired: false,
    actionRecording: true,
    inactiveComputerDays: 14,
    modelAllowlist: {
      enabled: true,
      models: ["openai/gpt-5.6-terra", "anthropic/claude-sonnet-5"],
    },
    mcpAllowlist: { enabled: false, servers: [] },
    skillSharing: false,
    proactiveDailyRuns: 24,
    modelSelection: true,
    context: {
      builtInModel: "openai/gpt-5.6-terra",
      directoryGroups: ["Finance", "Sales"],
      apps: [
        {
          id: "composio-gmail",
          title: "Gmail",
          url: "https://mcp.composio.dev/gmail",
        },
      ],
      defaultDestinations: ["github.com", "registry.npmjs.org"],
      scim: {
        configured: true,
        connectionId: "directory",
        baseUrl: "https://openbot.acme.com/api/auth/scim/v2",
        rotating: false,
      },
      otel: { configured: false },
      actionRecordRetentionDays: 30,
    },
  });
export const getGetOrganizationSettingsMockHandler = jsonHandler<
  OrganizationSettings,
  { organizationId: string }
>("get", `${ORG}/settings`, getGetOrganizationSettingsResponseMock);

export const getListTeamsResponseMock = (): TeamPage => ({
  teams: [
    {
      id: "Tm4Qx8LpV2nWc7RbY1sKd0Ze",
      name: "Sales",
      description: "Everybody who sells.",
      parentTeamId: null,
      source: "openbot",
      memberCount: 2,
      role: "maintainer",
      canManage: true,
      canMove: true,
      canDelete: true,
      createdAt: "2026-11-15T09:12:40.000Z",
    },
    {
      id: "Fn2Wc6Yt4Qh7M0be3sKq8xLp",
      name: "Finance",
      description: null,
      parentTeamId: null,
      source: "directory",
      memberCount: 1,
      role: null,
      canManage: false,
      canMove: true,
      canDelete: false,
      createdAt: "2026-11-15T09:20:05.000Z",
    },
  ],
  canCreate: true,
  nextCursor: null,
});
export const getListTeamsMockHandler = jsonHandler<
  TeamPage,
  { organizationId: string }
>("get", "*/api/v2/organizations/:organizationId/teams", getListTeamsResponseMock);

export const getGetAppTeamGrantsResponseMock = (): AppTeamGrants => ({
  teams: ["Tm4Qx8LpV2nWc7RbY1sKd0Ze"],
});
export const getGetAppTeamGrantsMockHandler = jsonHandler<
  AppTeamGrants,
  { organizationId: string; appId: string }
>("get", `${ORG}/apps/:appId/team-grants`, getGetAppTeamGrantsResponseMock);
export const getReplaceAppTeamGrantsMockHandler = jsonHandler<
  AppTeamGrants,
  { organizationId: string; appId: string },
  AppTeamGrantsInput
>("put", `${ORG}/apps/:appId/team-grants`, getGetAppTeamGrantsResponseMock);

export const getGetSkillTeamGrantsResponseMock = (): SkillTeamGrants => ({
  teams: ["Tm4Qx8LpV2nWc7RbY1sKd0Ze"],
});
export const getGetSkillTeamGrantsMockHandler = jsonHandler<
  SkillTeamGrants,
  { organizationId: string; skillId: string }
>("get", `${ORG}/skills/:skillId/team-grants`, getGetSkillTeamGrantsResponseMock);
export const getReplaceSkillTeamGrantsMockHandler = jsonHandler<
  SkillTeamGrants,
  { organizationId: string; skillId: string },
  SkillTeamGrantsInput
>("put", `${ORG}/skills/:skillId/team-grants`, getGetSkillTeamGrantsResponseMock);

export const getGetPersonResponseMock = (): GetPersonResponse => ({
  person: {
    id: "2fn8w1c6y4tq7h0mbe3s",
    email: "sam.ortiz@acme.com",
    name: "Sam Ortiz",
    image: null,
    role: "member",
    needsName: false,
    onboarding: { step: 3, completedAt: "2026-11-05T10:02:47.000Z" },
    providers: ["microsoft"],
    lastSignedInAt: "2026-11-13T17:41:30.000Z",
    revoked: false,
    configuredAdmin: false,
  },
  openbotVersion: "v1.0.3",
});

export const getListRoutineRunsResponseMock = (): RoutineRunPage => ({
  runs: [
    {
      id: "0f1e2d3c-4b5a-4968-8776-5a4b3c2d1e0f",
      status: "succeeded",
      startedAt: "2026-11-13T14:00:00.000Z",
      finishedAt: "2026-11-13T14:00:41.000Z",
      error: null,
      source: "schedule",
    },
  ],
  nextCursor: null,
});

export const getGetTaskResponseMock = (): TaskResponse => ({
  task: {
    id: "7c2d6b1f-6f10-4a53-9d51-5f0d6c0e2f1a",
    botId: "general-assistant",
    conversationId: "5f0d6c0e-2f1a-4a53-9d51-6f3d6b1f6f10",
    threadId: "6f3d6b1f-6f10-8a53-9d51-5f0d6c0e2f1a",
    title: "Reply to Sam about the spec",
    why: "Sam asked for the spec by Friday.",
    origin: "check_in",
    suggestionId: "0b1c6f0e-7f0e-4c1e-9d55-2f4a8c1b6e21",
    sourceApp: "Gmail",
    sourceLink: null,
    originConversationId: null,
    status: "ready_for_review",
    failure: null,
    failedAt: null,
    stoppedAt: null,
    next: "Read the draft and send it.",
    workingSince: null,
    lastActivityAt: "2026-11-14T09:05:00.000Z",
    resolvedAt: null,
    createdAt: "2026-11-14T09:00:00.000Z",
    updatedAt: "2026-11-14T09:05:00.000Z",
  },
});
