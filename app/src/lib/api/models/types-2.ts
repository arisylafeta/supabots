import type {
  ActionKind,
  AppAccountKind,
  ScopeKind4,
  SkipReason,
} from "./base";

export interface CapabilityChangeToCheck {
  scopeKind: ScopeKind4;
  scopeId?: string;
  capability: string;
  allowed: boolean | null;
}
export type CapabilityId =
  | "useBots"
  | "cloudBrowser"
  | "cloudNetwork"
  | "cloudComputer"
  | "localComputer"
  | "customRules"
  | "passwordManager"
  | "slackTeams"
  | "teamBots"
  | "ownerApps"
  | "isolatedComputers"
  | "proactive";
export interface CatalogueAppEntry {
  id: string;
  source: "catalogue";
  title: string;
  summary: string;
  appId: string | null;
  vendor: string;
  docsUrl: string;
  auth: "none" | "deployment-bearer" | "user-oauth" | "builtin";
  perInstance: boolean;
  oneStep: boolean;
}
export interface CheckInItem {
  id: string;
  botId: string;
  checkInId: string;
  title: string;
  detail: string;
  sourceApp: string | null;
  sourceRef: string | null;
  sourceLink: string | null;
  status: string;
  pingId: string | null;
  deliveredAt: string | null;
  resolvedAt: string | null;
  createdAt: string;
}
export interface CheckInRunAnswer {
  queued: boolean;
  skipped?: SkipReason;
  why?: string;
}
export interface ComponentCallRequest {
  function: string;
  arguments?: { [key: string]: unknown };
}
export interface Computer {
  id: string;
  computer: string;
  kind: "person" | "bot";
  personId?: string;
  person?: { name: string | null; email: string };
  botId?: string;
  running: boolean;
  startedAt: string | null;
  egress?: string | null;
  updateAvailable?: boolean;
}
export interface ComputerAction {
  id: string;
  surface: "cloud" | "local";
  botId: string | null;
  toolName: string;
  command: string;
  outcome: string;
  createdAt: string;
}
export interface ComputerChallenge {
  kind: "cloudflare" | "visible-challenge";
  reason: string;
  requestId: string;
}
export interface ComputerCommandResult {
  untrusted?: string;
  command: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
  timedOut: boolean;
  elapsedMs: number;
}
export interface ComputerControl {
  holder: "bot" | "human";
  since: string;
  requested: boolean;
  reason?: string;
  request?: {
    id: string;
    toolCallId?: string;
    reason: string;
    source: "model" | "cloudflare" | "visible-challenge" | "manual";
    status: string;
    createdAt: string;
    updatedAt: string;
    expiresAt?: string;
    finishedAt?: string;
    interruption?: string;
    url?: string;
    keepsPage?: boolean;
  };
  transitioning: boolean;
  resumeSnapshotRequired: boolean;
  recoveryRequired: boolean;
  secretId?: string;
  secretWanted?: string;
  secretRef?: string;
  secretSnapshotId?: number;
  secretEnded?: { id: string; supplied: boolean; reason?: string };
  heldBy?: string;
}
export interface ComputerFileEntry {
  path: string;
  kind: "file" | "folder";
  bytes?: number;
}
export interface ComputerFrame {
  base64: string;
  width: number;
  height: number;
  capturedAt: string;
  url?: string;
}
export interface ComputerNotReady {
  ready: false;
  state: string;
  reason?: string;
}
export interface ComputerPageFrame {
  url: string;
  title: string | null;
  frame: string;
}
export type ComputerStatus = { botId: string; state: string; reason?: string };
export interface ConnectedAccount {
  id: string;
  identity: string | null;
  label: string;
  isDefault: boolean;
  connectedAt: string | null;
}
export interface ConnectionCheck {
  verified: boolean;
  verifiedAt: string | null;
  checkedAction: string | null;
}
export type ConnectionCheckState = ConnectionCheck & { checkable: boolean };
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
export type ConnectionValues = { [key: string]: string };
export interface ConversationGrant {
  id: string;
  threadId: string;
  botId: string;
  toolRef: string;
  effect: string;
  scope: string;
  account?: string;
  kind?: ActionKind;
  createdAt: string;
}
export interface ConversationMember {
  kind: "bot" | "person";
  id: string;
  name: string | null;
  email?: string;
  creator?: boolean;
}
export interface ConversationWork {
  kind: "handoff" | "routine";
  key: string;
  botId: string;
  botName: string | null;
  since: string;
  routineId?: string;
}
export interface CreateCheckInRequest {
  botId: string;
  conversationId: string;
  focus?: string;
  subject?: string;
  sourceLink?: string | null;
  intervalMinutes?: number;
  enabled?: boolean;
}
export interface CreateMemoryRequest {
  content: string;
  provenance?: string;
  enabled?: boolean;
  scope?: "user_global" | "bot_private";
  kind?: "semantic" | "procedural" | "episodic";
  pinned?: boolean;
  supersedesId?: string;
}
export interface CreateMemorySourceRequest {
  botId: string;
  toolRef: string;
  title: string;
  args?: { [key: string]: unknown };
}
export interface CreateRoutineRequest {
  botId: string;
  conversationId: string;
  instruction: string;
  title?: string;
  cron: string;
  timezone?: string;
  goalId?: string;
}
export interface Credential {
  id: string;
  kind:
    | "model"
    | "connector"
    | "agent"
    | "mcp"
    | "mcp_oauth_client"
    | "mcp_user_token";
  provider: string;
  keyId: string;
  metadata: { [key: string]: unknown };
  createdAt: string;
  revokedAt: string | null;
}
export interface CredentialInput {
  kind: "model" | "connector" | "mcp";
  provider: string;
  keyId?: string;
  metadata?: { [key: string]: string };
  secret: string;
}
export interface Delivery {
  id: string;
  transport: "push" | "slack" | "teams" | "sms";
  kind: "reply" | "question" | "approval" | "attention";
  state: string;
  error: string | null;
  conversationId: string;
  botId: string;
  createdAt: string;
}
export interface Destination {
  id: string;
  transport: "slack" | "teams" | "sms";
  conversationId: string;
  botId: string;
  address: string;
  optedOutAt: string | null;
  createdAt: string;
}
export interface Device {
  id: string;
  platform: "ios" | "android";
  createdAt: string;
}
export interface DirectoryAppEntry {
  id: string;
  source: "directory";
  title: string;
  summary: string;
  appId: string | null;
  logo: string | null;
  categories: string[];
  actionCount: number;
  classifiedCount: number | null;
  permissionCount: number | null;
  scopedActionCount: number | null;
  connectsWith: "sign-in" | "key" | "nothing";
}
export type ExportAuditEventsParams = {
  eventType?: string;
  excludeEventType?: string;
  excludeCalls?: string;
  actorUserId?: string;
  initiatorKind?: string;
  targetType?: string;
  targetId?: string;
  bot?: string;
  app?: string;
  tool?: string;
  effect?: "read" | "write";
  intent?: string;
  rule?: string;
  from?: string;
  to?: string;
};
export interface GitHubAuthorization {
  provider: "github";
  authorizationUrl: string;
}
export interface GithubEventSource {
  id: string;
  source: "github";
  repository: string;
  createdAt: string;
  webhookPath: string;
}
export interface GiveableApp {
  id: string;
  title: string;
  logo: string | null;
  account: AppAccountKind;
}
export interface GoalRun {
  id: string;
  status: string;
  replyText: string | null;
  error: string | null;
  waiting: { kind: string; requestId?: string; [key: string]: unknown } | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}
export interface GoalSubscription {
  source:
    | "manual"
    | "slack"
    | "github"
    | "schedule"
    | "connector"
    | "webhook"
    | "linear"
    | "sentry"
    | "pagerduty"
    | "email";
  eventType: string;
}
export interface GoalTriggerFilter {
  eventTypes?: string[];
  field?: { path: string; equals: string };
}
export type GoalTriggerKind =
  | "webhook"
  | "github"
  | "linear"
  | "sentry"
  | "pagerduty"
  | "email"
  | "slack";
export interface HostAccessGrant {
  id: string;
  botId: string;
  actorId: string;
  displayName: string;
  revoked: boolean;
}
export interface HostAccessOperation {
  operationId: string;
  targetOperationId?: string;
  kind:
    | "choose_folder"
    | "list_files"
    | "read_file"
    | "write_file"
    | "run_command"
    | "cancel"
    | "stop";
  botId: string;
  actorId: string;
  grantId?: string;
  botName?: string;
  relativePath?: string;
  content?: string;
  command?: string;
  writable?: boolean;
  commandPolicy?: "ask" | "allow" | "never";
  expiresAt?: number;
}
export interface IdentityProvider {
  id: string;
  issuer: string;
  domain: string;
  protocol: "saml" | "oidc";
  registeredBy: string | null;
}
export type InvitationSender = { name: string | null; email: string };
