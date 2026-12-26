import type { AuditFilters } from "@openbot/shared/audit-filters";
import type { BotAvatarDesign } from "@openbot/shared/bot-avatar-design";
import type { BrowserTab } from "@openbot/shared/openbot-browser";
import type { VoiceTranscriptEntry } from "@openbot/shared/voice-session";
import type { WhatIfAction, WhatIfLabels } from "@openbot/shared/what-if";
import type * as B from "./base";
import type * as T1 from "./types-1";
import type * as T2 from "./types-2";
import type * as T3 from "./types-3";

export interface SetupChecklist {
  audience: "admin" | "member";
  rows: {
    id: "intelligence" | "model" | "computer" | "apps" | "chat";
    scope: "deployment";
    title: string;
    required: boolean;
    status: "ready" | "needs_setup" | "not_checked";
    ready: boolean;
    detail: string;
    fix:
      | {
          kind: "env";
          names: string[];
          docsUrl: string;
          page?: { label: string; path: string };
        }
      | { kind: "page"; label: string; path: string; docsUrl?: string }
      | null;
  }[];
}
export type SharedApp = { serverId: string; title: string };
export type SharedUseAudience = "owner" | "people" | "team";
export interface SharedUseMember {
  kind: "user" | "group" | "team";
  value: string;
}
export interface SharedUseApproval {
  audience: SharedUseAudience;
  outsideInput: boolean;
  members: SharedUseMember[];
}
export type SharedAccountApproval = SharedUseApproval;
export type ShortenedToolNames = { names: { [key: string]: string } };
export type SignInStatus = string;
export interface Skill {
  slug: string;
  title: string;
  summary: string;
  instructions: string;
  tools: string[];
  ownerId: string | null;
  botIds: string[];
  usableOnYourBots: boolean;
}
export interface SkillInput {
  title: string;
  summary?: string;
  instructions: string;
  tools: string[];
  forEveryone?: boolean;
}
export type SkillSharingOutcomeSharing = "requested" | "approved" | "declined";
export interface SkillSharingRequest {
  id: string;
  personId: string;
  name: string;
  skillName: string;
  requestedAt: string;
}
export type SkillTeamGrants = B.TeamList;
export type SkillTeamGrantsInput = B.TeamList;
export interface SlackLinkCode {
  provider: "slack";
  code: string;
  expiresAt: string;
  instruction: string;
}
export type TaskSteer = { text: string; at: string };
export interface TaskTurn {
  askId: string;
  startedAt: string;
  endedAt: string;
  workedSeconds: number;
  runs: number;
  model: string | null;
}
export interface Team {
  id: string;
  name: string;
  description: string | null;
  parentTeamId: string | null;
  source: "openbot" | "directory";
  memberCount: number;
  role: ("maintainer" | "member") | null;
  canManage: boolean;
  canMove: boolean;
  canDelete: boolean;
  createdAt: string;
}
export type TeamBotAudience = "team" | "people";
export type TeamBotConsentAnswerDecision =
  | "allow_once"
  | "allow_always"
  | "allow_all_team_bots"
  | "skip";
export type Transcription = B.Wrap<"text", string>;
export interface UpdateBotAvatarRequest {
  avatarDesign: BotAvatarDesign | null;
  onlyIfUnset?: boolean;
}
export interface UpdateCapabilityRequest {
  organization?: (boolean | null) | null;
  roles?: { admin?: (boolean | null) | null; member?: (boolean | null) | null };
  groups?: { [key: string]: (boolean | null) | null };
  teams?: { [key: string]: (boolean | null) | null };
}
export type UpdateCheckInRequest = Pick<
  T2.CreateCheckInRequest,
  "focus" | "intervalMinutes" | "enabled"
>;
export type UpdateLearningSettingsRequest = Partial<T3.LearningSettings>;
export type UpdateMemoryRequest = Partial<
  Pick<
    T3.Memory,
    "content" | "enabled" | "reviewState" | "scope" | "kind" | "pinned"
  >
>;
export type UpdatePreferencesRequest = Partial<
  Omit<T3.Preferences, "noticesDue" | "starterTourChannelId" | "narration">
> & { narration?: "on" | "off" };
export type UpdateRoute = "all" | ("push" | "slack" | "teams" | "sms")[];
export type UpdateRoutineRequest = Partial<
  Pick<T2.CreateRoutineRequest, "title" | "instruction" | "cron" | "timezone">
>;
export interface VoiceSession {
  id: string;
  conversationId: string;
  anchorMessageId: string | null;
  startedAt: string;
  endedAt: string;
  transcript: VoiceTranscriptEntry[];
  durationSeconds: number;
  summary: string | null;
  summaryStatus: "ready" | "failed";
}
export type WhatIfReading =
  | {
      understood: "yes";
      action: WhatIfAction;
      labels: WhatIfLabels;
      missing: string | null;
    }
  | { understood: "no"; unclear: string };
export interface AiConnection {
  provider: T1.AiConnectionProvider | null;
  login: T1.AiConnectionLogin | null;
  model: string | null;
  endpointHost: string | null;
  keySet: boolean;
  ready: boolean;
  source: "stored" | "environment" | "none";
  editable: boolean;
  saved: {
    provider: T1.AiConnectionProvider;
    login: T1.AiConnectionLogin;
    endpointHost: string | null;
  }[];
  changedAt: string | null;
}
export interface AiConnectionInput {
  provider: T1.AiConnectionProvider;
  login: T1.AiConnectionLogin;
  apiKey?: string;
  useSavedKey?: boolean;
  baseUrl?: string;
  model?: string;
}
export interface App {
  id: string;
  title: string;
  source: "catalogue" | "address" | "directory";
  directoryEntryId: string | null;
  address: string | null;
  logo: string | null;
  vendor: string | null;
  summary: string;
  docsUrl: string;
  connectsWith: ("sign-in" | "key" | "nothing" | "unreadable") | null;
  hasCredential: boolean;
  dynamicClient: boolean;
  signIn: boolean;
  entraScope: string | null;
  accountMode: ("personal" | "shared") | null;
  sharedAccountConnected: boolean;
  sharedOnly: boolean;
  ownerGrants: "any" | "admin";
  ownerGrantsChosen: ("any" | "admin") | null;
  addedBy: string | null;
  toolsRefreshedAt: string | null;
  lastError: string | null;
  skippedTools: string[];
  tools: T1.AppTool[];
  withdrawn: T1.AppWithdrawnGrant[];
}
export interface AppAccessApproval {
  appAccessRequest: T1.AppAccessRequest;
  enabled: boolean;
  granted: string[];
}
export interface AppAccountModeChange {
  mode: "personal" | "shared";
  applied: boolean;
  accountsEnded: { holder: "person" | "deployment"; count: number };
  bots: { botId: string; approval: SharedAccountApproval }[];
}
export type AppAccountModeRequestApprovals = {
  [key: string]: SharedAccountApproval;
};
export type AppDirectoryEntry = T2.CatalogueAppEntry | T2.DirectoryAppEntry;
export interface AppError {
  source: T1.AppErrorSource;
  type: string;
  message: string;
  stack?: string;
  surface: "web" | "desktop" | "mobile";
  appVersion?: string;
}
export interface ApprovalRuleDraftCheck {
  ok: boolean;
  error?: string;
  problems?: T1.ApprovalRuleDraftProblem[];
}
export interface ApprovalRuleDraftReplayChange {
  id: string;
  createdAt: string;
  ownerUserId: string | null;
  initiator: T1.ApprovalRuleDraftInitiator;
  bot: string;
  toolRef: string;
  effect: string;
  scope: string;
  subject: T1.ApprovalRuleDraftSubject;
  was: "allow" | "ask" | "hand_off" | "deny";
  wasSource: string;
  would: "allow" | "ask" | "hand_off" | "deny";
  change: "removes_ask" | "adds_ask" | "stricter" | "looser" | "fixed";
  person:
    | (
        | "allow_once"
        | "allow_conversation"
        | "allow_always"
        | "deny"
        | "handled"
        | "waiting"
        | "withdrawn"
      )
    | null;
  rule: number;
  reason: string;
}
export interface ApprovalSettings {
  enforceAutoReview: boolean;
  customRulesEnabled: boolean;
  hostCommandsCap: B.HostCmdPolicy;
  actionKinds: T1.ApprovalActionKinds;
}
export interface AuditAnswer {
  answerable: "yes" | "partly" | "no";
  unanswered: string | null;
  filters: AuditFilters;
  reading: string | null;
  labels: T1.AuditFilterLabels;
}
export interface Bot {
  id: string;
  name: string;
  title: string;
  roleDescription: string;
  avatarSeed: string;
  avatarDesign?: BotAvatarDesign | null;
  visibility: T1.BotVisibility;
  hidden: boolean;
  pinned: boolean;
  systemOwned: boolean;
  readonly packageBotId?: string | null;
  endpoint: string | null;
  hasAuth: boolean;
  hasCallbackToken: boolean;
  isolated: boolean;
  instructions?: string;
  framework?: string;
  canManage: boolean;
  mine: boolean;
  withheld?: boolean;
  assignedToMe: boolean;
  builtIn: boolean;
  runsOnOpenBotModel: boolean;
  keyFromOpenBot: boolean;
  isolationActive: boolean;
  isolationOffReason: ("admin" | "deployment") | null;
}
export interface BotActivityItem {
  id: string;
  kind: T1.BotActivityItemKind;
  title: string;
  detail: string | null;
  status: string;
  at: string;
  channelId: string | null;
  needsYou: boolean;
  stoppable: boolean;
  cancellable: boolean;
}
export interface BotAttention {
  botId: string;
  name: string;
  questions: number;
  approvals: number;
  handoffs: number;
  unread: number;
  paused: boolean;
  notify: T1.BotNotify;
  items: number;
  tasks: { needsInput: number; ready: number; failed: number };
  waitingIn: string | null;
}
export interface BotBrowser {
  open: boolean;
  tabs: BrowserTab[];
  recorder?: T1.BrowserRecorderReport;
  recordingBy?: string;
  lastStoppedBy?: string;
  mine: boolean;
  recordingIsMine: boolean;
  recordRefused?: string;
}
export type BotGrantReplayChanges = {
  added: T1.BotGrantActionChange[];
  removed: T1.BotGrantActionChange[];
};
export interface BotGrantReplayReport {
  calls: number;
  runs: number;
  since: string | null;
  removedUsed: T1.BotGrantReplayedAction[];
  callsLost: number;
  refusedGiven: T1.BotGrantReplayedAction[];
  callsGained: number;
  addedUnusedWrites: { ref: string; name: string; destructive: boolean }[];
  addedUnusedReads: number;
}
export interface BotGrantTranslation {
  actions: string[];
  grants: string[];
  otherApps: string[];
  summary: string | null;
  explanation: string | null;
  check: T1.BotGrantCheck;
  warning: string | null;
}
export interface BotLifecycle {
  botId: string;
  paused: boolean;
  pausedAt: string | null;
  notify: T1.BotNotify;
}
export interface BoundariesDraft {
  mode: "enforce" | "dry-run";
  deny?: string[];
  allow?: string[];
  labels?: { [key: string]: T1.BoundaryRuleLabelInput };
}
export type BoundariesInputLabels = {
  [key: string]: T1.BoundaryRuleLabelInput;
};
export interface BoundaryTranslation {
  rule: string;
  effect: "deny" | "allow";
  summary: string | null;
  explanation: string | null;
  compile: T3.RuleCheck;
  warning: string | null;
}
export interface Capability {
  id: T2.CapabilityId;
  title: string;
  description: string;
  default: boolean;
  organization: boolean | null;
  roles: { owner?: boolean; admin?: boolean; member?: boolean };
  groups: { [key: string]: boolean };
  teams?: { [key: string]: boolean };
}
