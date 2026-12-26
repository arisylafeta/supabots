import type { AttachmentLimits } from "@openbot/shared/attachments";
import type { BotAvatarDesign } from "@openbot/shared/bot-avatar-design";
import type { EgressRule } from "@openbot/shared/egress";
import type { BrowserTab } from "@openbot/shared/openbot-browser";
import type * as B from "./base";
import type * as T1 from "./types-1";
import type * as T2 from "./types-2";
import type * as T3 from "./types-3";

export interface CapabilityChange {
  scopeKind: T1.CapabilityChangeScopeKind;
  scopeId?: string;
  capability: T2.CapabilityId;
  allowed: (boolean | null) | null;
}
export interface CapabilityPreview {
  check: T3.RuleCheck;
  people: {
    id: string;
    email: string;
    name: string | null;
    role: string;
    groups: string[];
    capabilities: {
      capability: T2.CapabilityId;
      title: string;
      before: T1.CapabilityAnswer;
      after: T1.CapabilityAnswer;
      activity?: {
        what: string;
        count: number;
        more: boolean;
        recent: T1.AuditEvent[];
      };
    }[];
  }[];
  counts: {
    people: number;
    losing: number;
    gaining: number;
    keeping: number;
    unchanged: number;
  };
  activity: {
    days: number;
    unmapped: { capability: T2.CapabilityId; title: string }[];
  };
  warning: string | null;
}
export interface CapabilityTranslation {
  changes: {
    scopeKind: B.ScopeKind4;
    scopeId: string;
    capability: string;
    allowed: boolean | null;
  }[];
  summary: string | null;
  explanation: string | null;
  check: T3.RuleCheck;
  warning: string | null;
}
export interface CheckIn {
  id: string;
  botId: string;
  conversationId: string;
  focus: string;
  subject: string;
  sourceLink: string | null;
  enabled: boolean;
  intervalMinutes: number;
  nextRunAt: string;
  lastRunAt: string | null;
  lastStatus: string;
  lastError: string | null;
  lastRun: T3.LastCheckIn | null;
  createdAt: string;
  updatedAt: string;
}
export interface Component {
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
    argumentSchema: { [key: string]: unknown };
    revision: number;
  } | null;
  draft: {
    title: string;
    description: string;
    source: T3.PlaygroundDraftSource | null;
  } | null;
  hasUnpublishedChanges: boolean | null;
  withheldFrom: string[] | null;
  functions: string[] | null;
  updatedBy: string | null;
  updatedAt: string;
}
export interface ComputerActionResult {
  action: "click" | "type" | "key" | "scroll";
  ref?: string;
  element?: { role: string; name: string };
  characters?: number;
  submitted?: boolean;
  key?: string;
  deltaY?: number;
  url: string;
  elapsedMs: number;
  opened?: string;
  challenge?: T2.ComputerChallenge;
}
export interface ComputerNavigation {
  untrusted?: string;
  challenge?: T2.ComputerChallenge;
  url: string;
  title: string;
  text: string;
  truncated: boolean;
  elapsedMs: number;
}
export type ComputerPage = B.Page<"computers", T2.Computer> & {
  isolation: "per-person" | "shared";
};
export interface ComputerSnapshot {
  untrusted?: string;
  challenge?: T2.ComputerChallenge;
  snapshotId: number;
  url: string;
  title: string;
  elements: {
    ref: string;
    role: string;
    name: string;
    value?: string;
    type?: string;
    disabled?: boolean;
    checked?: boolean;
    options?: string[];
    url?: string;
  }[];
  truncated: boolean;
}
export interface ConnectAppRequest {
  returnTo?: B.ReturnTo;
  anotherAccount?: boolean;
  values?: T2.ConnectionValues;
}
export interface Connection {
  appId: string;
  connectedAt: string;
  revoked: boolean;
  scope: string | null;
  check: T2.ConnectionCheckState | null;
  canAddAccount: boolean;
  accountLabel?: string | null;
  canDisconnect?: boolean;
}
export interface Conversation {
  id: string;
  name: string;
  botIds: string[];
  threadId: string;
  active: boolean;
  lastMessageAt: string | null;
  work?: T2.ConversationWork[];
}
export interface ConversationMessage {
  id: string;
  role: "person" | "bot" | "tool" | "system";
  personId: string | null;
  botId: string | null;
  text: string;
  status: string;
  createdAt: string | null;
  reason?: string;
  declined?: boolean;
  answeredBy?: string;
  consent?: { botId: string; serverId: string };
  toolCalls?: number;
  files?: T1.Attachment[];
}
export type ConversationSummary = Conversation & {
  summary: string | null;
  opening: string | null;
  lastMessage: string | null;
  lastMessagePreview?: string | null;
  lastMessageBotId: string | null;
  createdAt: string;
  pinned: boolean;
  lastReadAt: string | null;
  canRename: boolean;
  task: boolean;
  work: T2.ConversationWork[];
  busy?: boolean;
};
export interface CreateBotRequest {
  name: string;
  title: string;
  roleDescription: string;
  visibility: T1.BotVisibility;
  isolated?: boolean;
  instructions?: string;
  avatarDesign?: BotAvatarDesign | null;
}
export interface CreateGoalRequest {
  botId: string;
  conversationId: string;
  title: string;
  instruction: string;
  successCriteria?: string;
  subscriptions?: T2.GoalSubscription[];
  recurring?: boolean;
  endsWhenMet?: boolean;
}
export interface Deployment {
  edition: "team" | "personal";
  localEvaluation: boolean;
  generativeUi: boolean;
  selfHostBanner: boolean;
  transcription: boolean;
  voice: boolean;
  durableHistory: boolean;
  authProviders: ("google" | "microsoft" | "okta")[];
  ssoConfigured: boolean;
  ssoRequired: boolean;
  builtInBots: boolean;
  isolatedBots: boolean;
  botComputers: boolean;
  attachmentLimits?: AttachmentLimits;
  api?: string[];
  minimumClients?: T3.MinimumClients;
  securityMinimumClients?: T3.MinimumClients;
  launcherApi?: number;
  extensionApi?: number;
}
export interface Goal {
  id: string;
  botId: string;
  conversationId: string;
  threadId: string;
  title: string;
  instruction: string;
  successCriteria: string;
  status: string;
  progress: string;
  lastResult: string | null;
  subscriptions: T2.GoalSubscription[];
  recurring: boolean;
  endsWhenMet: boolean;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}
export type GoalTriggerConfig =
  | { kind: "webhook"; filter?: T2.GoalTriggerFilter }
  | { kind: "github"; repository?: string; filter?: T2.GoalTriggerFilter }
  | { kind: "linear"; filter?: T2.GoalTriggerFilter }
  | { kind: "sentry"; filter?: T2.GoalTriggerFilter }
  | { kind: "pagerduty"; filter?: T2.GoalTriggerFilter }
  | { kind: "email"; allowedSenders?: string[]; filter?: T2.GoalTriggerFilter }
  | {
      kind: "slack";
      teamId: string;
      mode: "mention" | "phrase" | "reaction" | "message";
      phrases?: string[];
      reactions?: string[];
      channels?: string[];
    };
export interface Invitation {
  id: string;
  organization: { id: string; slug: string; name: string };
  role: T1.AssignableRole;
  status: string;
  invitedBy: T2.InvitationSender;
  createdAt: string;
  expiresAt: string;
}
export interface LearningConfiguration {
  settings: T3.LearningSettings;
  automatic: T3.LearningAutomatic | null;
  organizationSpaceId?: string | null;
}
export type LearningEvidenceList = { evidence: T3.LearningEvidence[] };
export interface LearningPerson {
  personId: string;
  name: string;
  containerId: string;
  proposals: T3.LearningProposal[] | null;
}
export type LearningProposalDetail = T3.LearningProposal & {
  files: { path: string; content: string }[];
  insights: { id: string; statement: string; impact: string }[];
};
export interface LearningSpace {
  containerId: string;
  kind: "recordings" | "conversations";
  label: string;
  proposals: T3.LearningProposal[] | null;
  latestRun: T3.LearningRun | null;
  unavailable?: "learning-off";
}
export type MemoryPage = B.Page<"memories", T3.Memory>;
export interface ModelCatalogue {
  provider:
    | "anthropic"
    | "google"
    | "openai"
    | "openai-codex"
    | "github-copilot"
    | "openrouter"
    | "opencode"
    | "opencode-go"
    | "xai"
    | "ollama";
  source:
    | "openai"
    | "anthropic"
    | "google"
    | "xai"
    | "gateway"
    | "chatgpt"
    | "claude";
  exposure: "all" | "allowed";
  default: string;
  models: T3.ModelOption[];
  choosable: boolean;
  listed: boolean;
}
export interface NetworkPolicy {
  id: string;
  scopeKind: string;
  scopeId: string;
  mode: T3.NetworkMode;
  rules: EgressRule[];
  locked: boolean;
  updatedBy: string | null;
  updatedAt: string;
}
export interface NetworkPolicyCandidate {
  scopeKind: T3.NetworkPolicyCandidateScopeKind;
  scopeId?: string;
  mode: T3.NetworkMode;
  rules: EgressRule[];
  locked?: boolean;
  limit?: number;
}
export interface NetworkPolicyInput {
  mode: T3.NetworkMode;
  rules: EgressRule[];
  locked?: boolean;
  authoring?: T1.Authoring;
}
export interface NetworkTranslation {
  mode: "allowlist_only" | "defaults_plus_allowlist";
  rules: { type: string; value: string; ports?: string }[];
  summary: string | null;
  reachable: string[];
  explanation: string | null;
  check: T3.RuleCheck;
  warning: string | null;
}
export interface OrganizationInvitation {
  id: string;
  email: string;
  role: T1.AssignableRole;
  status: string;
  invitedBy: T2.InvitationSender;
  createdAt: string;
  expiresAt: string;
}
export interface OrganizationSettingsContext {
  readonly builtInModel: string | null;
  readonly directoryGroups: string[];
  readonly apps: { id: string; title: string; url: string }[];
  readonly defaultDestinations: string[];
  readonly scim: {
    configured: boolean;
    connectionId: string;
    baseUrl: string | null;
    rotating: boolean;
  };
  readonly otel: { configured: boolean };
  readonly actionRecordRetentionDays: number;
  readonly computerMode?: T3.OrganizationSettingsContextComputerMode;
}
export interface Person {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  role: string;
  needsName: boolean;
  onboarding: T3.OnboardingStatus | null;
  providers: string[];
  lastSignedInAt: string | null;
  revoked: boolean;
  configuredAdmin: boolean;
}
export interface PersonBrowser {
  open: boolean;
  tabs: BrowserTab[];
  browser?: "chrome" | "msedge" | "chromium";
  window?: "native" | "screen";
  recorder?: T1.BrowserRecorderReport;
  real?: { connected: boolean; browsers: ("chrome" | "msedge")[] };
  activity?: {
    phase: "idle" | "starting" | "recording" | "stopping";
    recordingId?: string;
    title?: string;
    startedAt?: number;
    actions: number;
  };
  available: boolean;
  note?: string;
  problem?: string;
  shows?: "native" | "screen";
  computerId: string;
  narration?: "own" | "external";
}
