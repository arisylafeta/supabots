import type {
  LearningTarget,
  PersonalLearnedSkill,
} from "@openbot/shared/learning";
import type { ActionKind, SkinName, SkipReason } from "./base";
import type { ApprovalRuleDraftRow } from "./types-1";
import type { ExportAuditEventsParams } from "./types-2";

export interface LastCheckIn {
  outcome: "running" | "quiet" | "raised" | "failed" | "skipped";
  trigger: "schedule" | "run_now";
  skipReason: SkipReason | null;
  why: string | null;
  itemsRaised: number;
  startedAt: string;
  finishedAt: string | null;
}
export interface LearnedSkill {
  name: string;
  description: string;
  files: { path: string; text: string | null }[];
  recordings?: { id: string; title: string | null; available: boolean }[];
}
export interface LearningAutomatic {
  state:
    | "off"
    | "saved"
    | "assigned"
    | "absent"
    | "not_entitled"
    | "learning_off"
    | "unavailable"
    | "pending";
  containerId?: string;
  instructions?: string;
  canCreate?: boolean;
  createError?: string;
}
export type LearningEvidence =
  | {
      kind: "conversation";
      threadId: string;
      threadName: string | null;
      threadPresent: boolean;
      unavailable: "snapshot-missing" | "snapshot-unreadable" | null;
      messageCount: number;
      cited: {
        id: string;
        role: "user" | "assistant" | "tool";
        content: string;
      }[];
    }
  | {
      kind: "recording";
      trajectoryId: string;
      trajectoryPresent: boolean;
      unavailable: "snapshot-missing" | "snapshot-unreadable" | null;
      eventCount: number;
      events: { seq: number; name: string; offsetMs: number }[];
    };
export interface LearningProposal {
  id: string;
  runId: string;
  operation: "add" | "update" | "remove";
  status: string;
  title: string;
  description: string;
  reason: string;
  createdAt: string;
  reviewedAt: string | null;
  publishedSkillId: string | null;
}
export interface LearningReview {
  proposalId: string;
  operation: "add" | "update" | "remove";
  status: "approved" | "rejected";
  publishedSkillId: string | null;
}
export interface LearningRun {
  id: string;
  status: string;
  triggerSource: "automatic" | "manual";
  proposalCount: number | null;
  insightCount: number | null;
  failureCode: string | null;
  failure: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}
export interface LearningSettings {
  enabled: boolean;
  defaultTarget: LearningTarget | null;
  bots: { [key: string]: LearningTarget | null };
  personalReview: "admins" | "people";
}
export interface LinkedAccount {
  id: string;
  provider: "slack" | "github";
  title: string;
  handle: string | null;
  status: string;
  createdAt: string;
}
export type LinkedAccountProvider = { id: "slack" | "github"; title: string };
export type ListAuditEventsParams = ExportAuditEventsParams & {
  limit?: number;
  cursor?: string;
};
export type ListBotsScope = "caller" | "organization";
export interface Memory {
  id: string;
  content: string;
  provenance: string;
  sourceId: string | null;
  enabled: boolean;
  reviewState: "unreviewed" | "confirmed" | "edited";
  formedBy: "person" | "import" | "bot" | "intelligence";
  formedByBotId: string | null;
  sourceApp: string | null;
  sourceLink: string | null;
  observedAt: string | null;
  scope?: "user_global" | "bot_private";
  kind?: "semantic" | "procedural" | "episodic";
  pinned?: boolean;
  sourceRef?: string | null;
  supersededBy?: string | null;
  isActive?: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface MemorySource {
  id: string;
  botId: string;
  toolRef: string;
  title: string;
  args: { [key: string]: unknown };
  enabled: boolean;
  syncStatus: string;
  syncError: string | null;
  lastSyncAt: string | null;
  nextSyncAt: string;
  createdAt: string;
  updatedAt: string;
}
export interface MemorySourceTool {
  ref: string;
  title: string;
  description: string;
  inputSchema: { [key: string]: unknown };
}
export interface MinimumClients {
  web?: string;
  desktop?: string;
  mobile?: string;
  recorder?: string;
}
export interface ModelChoice {
  model: string | null;
  effort: string | null;
  unverified?: { model: string; label: string };
}
export interface ModelOption {
  id: string;
  label: string;
  provider?: string;
  providerLabel?: string;
  vendor?: string;
  efforts?: string[];
  defaultEffort?: string;
}
export interface ModelUsage {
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
}
export type NetworkMode =
  | "allow_all"
  | "defaults_plus_allowlist"
  | "allowlist_only";
export type NetworkPolicyCandidateScopeKind = "organization" | "group" | "team";
export interface NetworkReplayReport {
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
}
export interface NotificationTransportOption {
  id: "push" | "slack" | "teams" | "sms";
  title: string;
}
export interface NudgeEvent {
  nudge: string;
  action: "shown" | "clicked" | "dismissed";
  place: "card" | "settings";
  surface: "web" | "desktop";
}
export interface OidcIdentityProviderRequest {
  protocol: "oidc";
  id: string;
  domain: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
}
export type OnboardingStatus = { step: number; completedAt: string | null };
export interface Organization {
  personal: boolean;
  id: string;
  slug: string;
  name: string;
  role: string;
  active: boolean;
}
export interface OrganizationMember {
  removable: boolean;
  assignableRoles: string[];
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  role: string;
  joinedAt: string;
}
export type OrganizationSettingsContextComputerMode =
  | "per-person"
  | "shared"
  | "none";
export type PersonApprovalRule = ApprovalRuleDraftRow & {
  id: string;
  account: string | null;
  kind: ActionKind | null;
  createdAt: string;
};
export interface PersonBrowserWindowOpened {
  ok: true;
  computerId: string;
  browser: "chrome" | "msedge" | "chromium";
  window: "native" | "screen";
  narration: "own" | "external";
}
export interface PersonCapabilities {
  capabilities: { [key: string]: boolean };
  enforced: boolean;
}
export interface PersonLearning {
  mode: "closed" | "open" | "choose";
  sharingAllowed: boolean;
  autoApprove: boolean | null;
  skills: PersonalLearnedSkill[] | null;
  unavailable?: "off" | "unavailable";
}
export type PersonLearningChoices = Pick<
  PersonLearning,
  "mode" | "autoApprove"
>;
export interface PersonRealBrowserOpened {
  ok: true;
  opened: "real" | "store";
  browser: "chrome" | "msedge";
}
export interface PlaygroundDraftSource {
  html: string;
  css: string;
  jsFunctions: string;
  argumentSchema: { [key: string]: unknown };
  sampleArguments: { [key: string]: unknown };
}
export interface Preferences {
  messageListEmphasis: "agent" | "thread";
  selfHostBannerDismissed: boolean;
  dismissedNotices: string[];
  readonly noticesDue?: readonly string[];
  narration: ("on" | "off") | null;
  skin: SkinName;
  proactive: "on" | "off";
  readonly starterTourChannelId?: string;
}
export interface ProductEvent {
  kind: "result_viewed" | "result_copied";
  threadId: string;
  messageId: string;
  runId?: string;
  surface: "web" | "desktop" | "mobile";
}
export interface QuestionPart {
  header: string;
  question: string;
  options?: string[];
}
export interface Reaction {
  messageId: string;
  agentId: string;
  emoji: string;
  createdAt: string;
}
export interface Recording {
  id: string;
  title: string | null;
  recordedAt: string;
  ended: "succeeded" | "stopped" | "sending" | "unknown" | "missing";
  reason: string | null;
}
export interface RecordingTitles {
  recordings: { id: string; title: string | null }[];
}
export type ReviewerGuidanceCheck = { ok: boolean; error?: string };
export interface ReviewerGuidanceReplaySample {
  calls: number;
  skippedSafety: number;
}
export interface Routine {
  id: string;
  botId: string;
  schedule: string;
  cron: string;
  timezone: string;
  instruction: string;
  title: string | null;
  conversation: {
    id: string;
    name: string | null;
    title: string | null;
    gone: boolean;
  };
  enabled: boolean;
  nextRunAt: string;
  lastRun: { status: string | null; at: string | null } | null;
  goalId: string | null;
  createdAt: string;
}
export interface RoutineRun {
  id: string;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
  source: "schedule" | "run_now" | "trigger";
}
export type RuleCheck = { ok: boolean; error?: string; problems?: unknown[] };
export interface SamlIdentityProviderRequest {
  protocol: "saml";
  id: string;
  domain: string;
  issuer: string;
  entryPoint: string;
  metadata: string;
}
export interface SavedLogin {
  id: string;
  origin: string;
  username: string;
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
}
