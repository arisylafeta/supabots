import type { EgressRule } from "@openbot/shared/egress";
import type * as B from "./base";
import type * as I from "./inferred";
import type { Authoring, RuleCheck } from "./types-1";

export type AccountDisconnection = {
  remaining: number;
  connectionEnded: boolean;
  revocationRequested: boolean;
};
export type ActionAuthorizations = {
  readable: boolean;
  reason: string | null;
  actions: (
    | {
        action: string;
        state: "authorized";
        scopes: string[];
        authorization: "held" | "not-required";
      }
    | { action: string; state: "needs-consent"; scopes: string[] }
    | { action: string; state: "needs-admin"; missing: string[] }
    | { action: string; state: "unknown"; reason: string }
  )[];
};
export type AuthorizeActionRequest = { action: string; returnTo?: B.ReturnTo };
export type ConnectedAccount = {
  id: string;
  identity: string | null;
  label: string;
  isDefault: boolean;
  connectedAt: string | null;
};
export type ConnectionCheck = {
  verified: boolean;
  verifiedAt: string | null;
  checkedAction: string | null;
};
export type ConnectionCheckState = ConnectionCheck & { checkable: boolean };
export type ConnectionValues = Record<string, string>;
export type ConnectAppRequest = {
  returnTo?: B.ReturnTo;
  anotherAccount?: boolean;
  values?: ConnectionValues;
};
export type Connection = {
  appId: string;
  connectedAt: string;
  revoked: boolean;
  scope: string | null;
  check: ConnectionCheckState | null;
  canAddAccount: boolean;
  accountLabel?: string | null;
  canDisconnect?: boolean;
};
export type SharedConnection = {
  appId: string;
  connected: boolean;
  connectedAt: string | null;
  connectedBy: string | null;
  accountName: string | null;
  check: ConnectionCheckState | null;
};
export type ConnectionStart =
  | { next: "consent"; authorizationUrl: string }
  | {
      next: "form";
      fields: {
        name: string;
        label: string;
        help: string;
        required: boolean;
        secret: boolean;
        default: string | null;
      }[];
      guide: { steps: string; url: string | null } | null;
    }
  | {
      next: "connected";
      verified: boolean | null;
      checkedAction: string | null;
    };
export type SharedUseAudience = "owner" | "people" | "team";
export type SharedUseMember = {
  kind: "user" | "group" | "team";
  value: string;
};
export type SharedUseApproval = {
  audience: SharedUseAudience;
  outsideInput: boolean;
  members: SharedUseMember[];
};
export type SharedAccountApproval = SharedUseApproval;
export type AppAccountModeRequestApprovals = Record<
  string,
  SharedAccountApproval
>;
export type AppAccountModeChange = {
  mode: "personal" | "shared";
  applied: boolean;
  accountsEnded: { holder: "person" | "deployment"; count: number };
  bots: { botId: string; approval: SharedAccountApproval }[];
};
export type BotSharedApp = {
  serverId: string;
  title: string;
  approval: SharedUseApproval | null;
  needed: SharedUseApproval;
  covered: boolean;
};
export type SharedUseRequest = {
  id: string;
  botId: string;
  botName: string;
  ownerUserId: string | null;
  serverId: string;
  title: string;
  proposed: SharedUseApproval;
  current: SharedUseApproval | null;
  reason: "publish" | "trigger" | "grant" | "refused_call";
  requestedBy: string;
  status: string;
  createdAt: string;
};
export type BotGrantActionChange = {
  ref: string;
  name: string;
  effect: "read" | "write";
  destructive: boolean;
};
export type BotGrantCheck = {
  ok: boolean;
  error?: string;
  problems?: { action: string; message: string }[];
};
export type BotGrantReplayedAction = BotGrantActionChange & {
  calls: number;
  lastCalled: string;
};
export type BotGrantReplayChanges = {
  added: BotGrantActionChange[];
  removed: BotGrantActionChange[];
};
export type BotGrantReplayReport = {
  calls: number;
  runs: number;
  since: string | null;
  removedUsed: BotGrantReplayedAction[];
  callsLost: number;
  refusedGiven: BotGrantReplayedAction[];
  callsGained: number;
  addedUnusedWrites: { ref: string; name: string; destructive: boolean }[];
  addedUnusedReads: number;
};
export type BotGrantTranslation = {
  actions: string[];
  grants: string[];
  otherApps: string[];
  summary: string | null;
  explanation: string | null;
  check: BotGrantCheck;
  warning: string | null;
};
export type SignInStatus = string;
export type NetworkMode =
  | "allow_all"
  | "defaults_plus_allowlist"
  | "allowlist_only";
export type NetworkPolicyCandidateScopeKind = "organization" | "group" | "team";
export type NetworkPolicy = {
  id: string;
  scopeKind: string;
  scopeId: string;
  mode: NetworkMode;
  rules: EgressRule[];
  locked: boolean;
  updatedBy: string | null;
  updatedAt: string;
};
export type NetworkPolicyPage = B.Page<"networkPolicies", NetworkPolicy>;
export type NetworkPolicyCandidate = {
  scopeKind: NetworkPolicyCandidateScopeKind;
  scopeId?: string;
  mode: NetworkMode;
  rules: EgressRule[];
  locked?: boolean;
  limit?: number;
};
export type NetworkPolicyInput = {
  mode: NetworkMode;
  rules: EgressRule[];
  locked?: boolean;
  authoring?: Authoring;
};
export type NetworkReplayReport = {
  scanned: number;
  covered: number;
  wouldBlock: number;
  wouldAllow: number;
  undecided: number;
  unchanged: number;
  hosts: {
    host: string;
    change: "block" | "allow";
    visits: number;
    bots: string[];
    lastVisit: string;
  }[];
  sites: number;
};
export type NetworkTranslation = {
  mode: "allowlist_only" | "defaults_plus_allowlist";
  rules: { type: string; value: string; ports?: string }[];
  summary: string | null;
  reachable: string[];
  explanation: string | null;
  check: RuleCheck;
  warning: string | null;
};
export type OidcIdentityProviderRequest = {
  protocol: "oidc";
  id: string;
  domain: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
};
export type SamlIdentityProviderRequest = {
  protocol: "saml";
  id: string;
  domain: string;
  issuer: string;
  entryPoint: string;
  metadata: string;
};
export type ModelUsage = {
  days: number;
  summary: {
    model: string;
    source: string;
    runs: number;
    refused: number;
    people: number;
    lastUsedAt: string;
  }[];
  recent: {
    id: string;
    email: string | null;
    agentId: string;
    model: string;
    source: string;
    allowed: boolean;
    createdAt: string;
  }[];
};
export type ComputerAction = {
  id: string;
  surface: "cloud" | "local";
  botId: string | null;
  toolName: string;
  command: string;
  outcome: string;
  createdAt: string;
};
export type ComputerNotReady = { ready: false; state: string; reason?: string };
export type ComputerPageFrame = {
  url: string;
  title: string | null;
  frame: string;
};
export type ComputerStatus = { botId: string; state: string; reason?: string };
export type ComponentCallRequest = {
  function: string;
  arguments?: Record<string, unknown>;
};
export type PlaygroundDraftSource = {
  html: string;
  css: string;
  jsFunctions: string;
  argumentSchema: Record<string, unknown>;
  sampleArguments: Record<string, unknown>;
};
export type Component = {
  name: string;
  title: string;
  kind: string;
  published: boolean;
  publishedAt: string | null;
  description: string | null;
  source: {
    html: string;
    css: string;
    jsFunctions: string;
    argumentSchema: Record<string, unknown>;
    revision: number;
  } | null;
  draft: {
    title: string;
    description: string;
    source: PlaygroundDraftSource | null;
  } | null;
  hasUnpublishedChanges: boolean | null;
  withheldFrom: string[] | null;
  functions: string[] | null;
  updatedBy: string | null;
  updatedAt: string;
};
export type TeamBotAudience = "team" | "people";
export type TeamBotConsentAnswerDecision =
  | "allow_once"
  | "allow_always"
  | "allow_all_team_bots"
  | "skip";
export type ListBotsScope = "caller" | "organization";
export type UpdateRouting = Record<
  "progress" | "decision" | "question" | "attention",
  I.UpdateRoute
>;
export type UpdateNotificationSettingsRequestRouting = Partial<UpdateRouting>;
export type Transcription = B.Wrap<"text", string>;
export type NudgeEvent = {
  nudge: string;
  action: "shown" | "clicked" | "dismissed";
  place: "card" | "settings";
  surface: "web" | "desktop";
};
export type ProductEvent = {
  kind: "result_viewed" | "result_copied";
  threadId: string;
  messageId: string;
  runId?: string;
  surface: "web" | "desktop" | "mobile";
};
