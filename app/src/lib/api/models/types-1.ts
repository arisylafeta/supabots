import type {
  ActionKind,
  AppAccountKind,
  AppRequestKind,
  EngAuthoring,
  HostCmdPolicy,
  ReturnTo,
  RuleBehaviour,
  ScopeKind4,
  TeamList,
} from "./base";

export interface AccountDisconnection {
  remaining: number;
  connectionEnded: boolean;
  revocationRequested: boolean;
}
export interface ActionAuthorizations {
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
}
export interface AddAppByAddress {
  from: "address";
  title: string;
  url: string;
  token?: string;
}
export interface AddAppFromDirectory {
  from: "directory";
  directoryEntryId: string;
  instanceHost?: string;
  credentialId?: string;
}
export type AiConnectionLogin = "plan" | "api-key" | "endpoint" | "oauth";
export type AiConnectionProvider =
  | "openai"
  | "anthropic"
  | "google"
  | "xai"
  | "unbiased"
  | "openai-compatible";
export interface AppAccessRequest {
  id: string;
  appId: string;
  appTitle: string;
  kind: AppRequestKind;
  status: string;
  botId: string | null;
  botName: string | null;
  requestedBy: string;
  requesterEmail: string | null;
  requesterName: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
}
export type AppErrorSource =
  | "error_boundary"
  | "window_error"
  | "unhandled_rejection";
export interface Approval {
  id: string;
  status: string;
  decision:
    | (
        | "allow_once"
        | "allow_conversation"
        | "allow_always"
        | "deny"
        | "handled"
      )
    | null;
  result: { error?: string } | null;
  createdAt: string;
  decidedAt: string | null;
  consumedAt: string | null;
  completedAt: string | null;
  left?: { done: boolean; message: string; answer: string };
  action: {
    botId: string;
    toolRef: string;
    effect: string;
    scope: string;
    threadId: string;
    toolCallId?: string;
    args?: unknown;
    target?: unknown;
    account?: string;
    policy?: {
      behaviour: "allow" | "ask" | "hand_off" | "deny";
      source: string;
      reason: string;
      kind?: ActionKind;
      closed?: boolean;
    };
  };
}
export type ApprovalActionKinds = Partial<
  Record<ActionKind, "open" | "ask" | "hand_off">
>;
export interface ApprovalPreferences {
  enabled: boolean;
  autoReview: boolean;
  hostCommands: HostCmdPolicy;
  effectiveHostCommands: HostCmdPolicy;
}
export interface ApprovalRuleDraftRow {
  botId: string;
  toolRef: string;
  effect: string;
  scope: string;
  behaviour: RuleBehaviour;
}
export type ApprovalRule = ApprovalRuleDraftRow & {
  id: string;
  createdBy: string | null;
  createdAt: string;
};
export type ApprovalRuleChange = Partial<ApprovalRuleDraftRow>;
export type ApprovalRuleDraftAuthoring = EngAuthoring;
export type ApprovalRuleDraftInitiator = { kind: string; id: string | null };
export interface ApprovalRuleDraftProblem {
  row: number;
  field: "botId" | "toolRef" | "effect" | "scope" | "behaviour";
  message: string;
}
export type ApprovalRuleDraftSavedRule = ApprovalRule & {
  revokedAt: string | null;
};
export interface ApprovalRuleDraftSubject {
  file?: string;
  page?: string;
  command?: string;
  folder?: string;
}
export type ApprovalRuleInput = Partial<
  Pick<ApprovalRuleDraftRow, "botId" | "effect" | "scope">
> &
  Pick<ApprovalRuleDraftRow, "toolRef" | "behaviour">;
export interface AppSetup {
  directoryAvailable: boolean;
  directoryProvider: ("composio" | "arcade") | null;
  redirectUri: string | null;
  authorizesPerAction: boolean;
  botsMayCallBack: boolean;
}
export type AppTeamGrants = TeamList;
export type AppTeamGrantsInput = TeamList;
export interface AppTool {
  name: string;
  ref: string;
  description: string;
  effect: "read" | "write";
  destructive: boolean;
  grantedTo: string[];
  ownerGrantedTo?: string[];
}
export interface AppWithdrawnGrant {
  ref: string;
  name: string;
  grantedTo: string[];
}
export type AssignableRole = "admin" | "member";
export interface Attachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
}
export interface AuditEvent {
  id: string;
  actorUserId: string | null;
  initiatorKind: string;
  initiatorId: string | null;
  eventType: string;
  targetType: string;
  targetId: string | null;
  payload: { [key: string]: unknown };
  createdAt: string;
}
export interface AuditFilterLabels {
  bots: { [key: string]: string };
  people: { [key: string]: string };
  apps: { [key: string]: string };
  rules: { [key: string]: string };
}
export interface AuditVocabulary {
  bots: { id: string; name: string }[];
  people: { id: string; name: string | null; email: string }[];
  apps: { key: string; name: string }[];
  tools: { app: string; tool: string; calls: number }[];
  rules: { rule: string; name: string | null; refusals: number }[];
}
export type Authoring = EngAuthoring;
export interface AuthorizeActionRequest {
  action: string;
  returnTo?: ReturnTo;
}
export type BotActivityItemKind =
  | "routine"
  | "responsibility"
  | "handoff"
  | "approval"
  | "question"
  | "follow_up";
export interface BotApp {
  id: string;
  title: string;
  logo: string | null;
  source: "catalogue" | "address" | "directory";
  account: AppAccountKind;
  connect: ("oauth" | "consent" | "key") | null;
  state:
    | "ready"
    | "not_connected"
    | "reconnect"
    | "shared_not_connected"
    | "shared_not_approved"
    | "disabled"
    | "not_granted"
    | "owner_grantable";
  unavailable:
    | (
        | "absent"
        | "directory_unavailable"
        | "scheme_unreadable"
        | "oauth_client_missing"
        | "token_missing"
      )
    | null;
  accountHolder: ("you" | "owner") | null;
  asksFirst: boolean;
  granted: boolean;
  ownerGrants: "any" | "admin";
  givenByOwner: boolean;
  needsConnect: boolean;
  connectedAt: string | null;
  requestKind: AppRequestKind | null;
  pendingRequest: {
    id: string;
    kind: AppRequestKind;
    createdAt: string;
  } | null;
}
export interface BotGrant {
  id: string;
  kind: "action" | "skill" | "bot";
  ref: string;
  action: {
    appId: string;
    name: string;
    description: string;
    destructive: boolean;
    read: boolean;
  } | null;
  skill: { slug: string; title: string; summary: string } | null;
}
export interface BotGrantActionChange {
  ref: string;
  name: string;
  effect: "read" | "write";
  destructive: boolean;
}
export type BotGrantChangesAuthoring = EngAuthoring;
export interface BotGrantCheck {
  ok: boolean;
  error?: string;
  problems?: { action: string; message: string }[];
}
export type BotGrantReplayedAction = BotGrantActionChange & {
  calls: number;
  lastCalled: string;
};
export interface BotHandoff {
  enabled: boolean;
  canGrant: boolean;
  reachable: string[];
  grantable: boolean;
}
export type BotNotify = "all" | "needs_input" | "none";
export interface BotResetCounts {
  conversations: number;
  sharedConversationsKept: number;
  memorySources: number;
  memories: number;
  routines: number;
  responsibilities: number;
  followUps: number;
  formedMemories: number;
  backgroundResearch: number;
  standingApprovals: number;
}
export type BotVisibility = "public" | "private";
export interface Boundaries {
  mode: "enforce" | "dry-run";
  deny: string[];
  allow: string[];
  labels: { [key: string]: { name: string; description: string } };
}
export interface BoundaryReplayChange {
  id: string;
  createdAt: string;
  kind: "computer" | "app";
  action: string;
  bot: string;
  page: string;
  element: { role: string; name: string } | null;
  command: string | null;
  file: string | null;
  initiator: { kind: string; id: string };
  was: "allowed" | "refused";
  would: "allowed" | "refused";
  rule: string | null;
  reason: string;
}
export type BoundaryRuleLabelInput = { name: string; description?: string };
export interface BrowserRecorderReport {
  connected: boolean;
  userId?: string;
  connectionId?: string;
  openbotUrl?: string;
  phase: "idle" | "starting" | "recording" | "stopping";
  recordingId?: string;
  title?: string;
  startedAt?: number;
  actions: number;
  narration: "own" | "external";
  voice?: "off" | "listening" | "muted" | "unavailable";
  lastStopped?: {
    recordingId: string;
    title: string;
    stoppedAt: number;
    actions: number;
    phrases: number;
    sending?: boolean;
    retrying?: string;
    kept?: "refused" | "signed-out";
    discarded?: boolean;
  };
}
export interface CapabilityAnswer {
  allowed: boolean;
  decidedBy: string;
  scopeId: string;
}
export type CapabilityChangeScopeKind = ScopeKind4;
