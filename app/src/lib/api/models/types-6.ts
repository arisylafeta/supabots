import type * as B from "./base";
import type * as T1 from "./types-1";
import type * as T2 from "./types-2";
import type * as T3 from "./types-3";
import type * as T4 from "./types-4";
import type * as T5 from "./types-5";

export interface Question {
  id: string;
  botId: string;
  conversationBotId: string;
  threadId: string;
  channelId?: string;
  question: string;
  why?: string;
  parts?: T3.QuestionPart[];
  createdAt: string;
}
export interface RecordingSkill {
  containerId: string;
  proposal: T3.LearningProposal;
}
export interface ReviewerGuidanceReplayRow {
  id: string;
  createdAt: string;
  ownerUserId: string;
  initiator: T1.ApprovalRuleDraftInitiator;
  bot: string;
  toolRef: string;
  effect: string;
  scope: string;
  subject: T1.ApprovalRuleDraftSubject;
  person: "allow_once" | "allow_always" | "deny";
  would: "proceed" | "ask" | "hand_off" | "unreviewed";
  outcome: "agree" | "let_through_denied" | "asked_allowed" | "unreviewed";
  reason: string;
  hadRequest: boolean;
}
export type RoutinePage = B.Page<"routines", T3.Routine>;
export type RoutineRunPage = B.Page<"runs", T3.RoutineRun>;
export interface SharedAppsAfterChange {
  approved: T4.SharedApp[];
  needsApproval: T4.SharedApp[];
}
export interface SharedConnection {
  appId: string;
  connected: boolean;
  connectedAt: string | null;
  connectedBy: string | null;
  accountName: string | null;
  check: T2.ConnectionCheckState | null;
}
export interface SignInRequest {
  id: string;
  botId: string;
  origin: string;
  reason: string | null;
  status: T4.SignInStatus;
  method: ("typed" | "saved" | "takeover") | null;
  outcome: string | null;
  threadId: string | null;
  toolCallId: string | null;
  controlRequestId: string | null;
  createdAt: string;
  expiresAt: string;
  resolvedAt: string | null;
  fillingUntil: string | null;
  savedLogins: { id: string; username: string }[];
  passwordManager: boolean;
}
export type SkillPage = B.Page<"skills", T4.Skill>;
export interface SkillSharingOutcome {
  skillName: string;
  sharing: T4.SkillSharingOutcomeSharing;
}
export interface Task {
  id: string;
  botId: string;
  agent?: { id: string; name: string } | null;
  conversationId: string;
  threadId: string | null;
  title: string;
  why: string | null;
  origin: "check_in" | "delegated";
  suggestionId: string | null;
  sourceApp: string | null;
  sourceLink: string | null;
  originConversationId: string | null;
  status: string;
  failure: string | null;
  failedAt: string | null;
  stoppedAt?: string | null;
  canTryAgain?: boolean;
  workingSince?: string | null;
  tryingAgainAt?: string | null;
  lastActivityAt?: string;
  next: string | null;
  resolvedAt: string | null;
  steer?: T4.TaskSteer | null;
  createdAt: string;
  updatedAt: string;
}
export interface TeamBot {
  botId: string;
  name: string;
  title: string;
  roleDescription: string;
  mine: boolean;
  audience: T4.TeamBotAudience;
  publishedAt: string;
  assigned: boolean;
  visibleToTeam: boolean;
  people?: string[];
  groups?: string[];
  teams?: string[];
  assignedGroups?: string[];
}
export type TeamPage = B.Page<"teams", T4.Team> & { canCreate: boolean };
export type UpdateApprovalSettingsRequest = Partial<T4.ApprovalSettings>;
export type UpdateBotRequest = T5.CreateBotRequest;
export type UpdateGoalRequest = Partial<
  Omit<T5.CreateGoalRequest, "botId" | "conversationId">
>;
export interface UpdateRouting {
  progress: T4.UpdateRoute;
  decision: T4.UpdateRoute;
  question: T4.UpdateRoute;
  attention: T4.UpdateRoute;
}
export type UpdateNotificationSettingsRequestRouting = Partial<UpdateRouting>;
export type VoiceSessionPage = B.Page<"sessions", T4.VoiceSession>;
export interface ApprovalRuleDraftReplayReport {
  scanned: number;
  matched: number;
  changed: number;
  removedAsks: number;
  removedDenied: number;
  addedAsks: number;
  fixed: number;
  changes: T4.ApprovalRuleDraftReplayChange[];
}
export interface ApprovalRuleDraftTranslation {
  rules: {
    botId: string;
    toolRef: string;
    effect: string;
    scope: string;
    behaviour: string;
  }[];
  summary: string | null;
  explanation: string | null;
  check: T4.ApprovalRuleDraftCheck;
  warning: string | null;
}
export interface BotActivity {
  inProgress: T4.BotActivityItem[];
  scheduled: T4.BotActivityItem[];
  onDemand: T4.BotActivityItem[];
  completed: T4.BotActivityItem[];
}
export type BotAttentionPage = B.Page<"attention", T4.BotAttention> & {
  lastPingId: string | null;
};
export type BotPage = B.Page<"bots", T4.Bot>;
export type BotResponse = B.Wrap<"bot", T4.Bot>;
export interface BotSharedApp {
  serverId: string;
  title: string;
  approval: T4.SharedUseApproval | null;
  needed: T4.SharedUseApproval;
  covered: boolean;
}
export type CapabilityPage = B.Page<"capabilities", T4.Capability>;
export type CheckInPage = B.Page<"checkIns", T5.CheckIn> & { allowed: boolean };
export interface GetPersonResponse {
  person: T5.Person;
  openbotVersion: string | null;
}
export type GoalPage = B.Page<"goals", T5.Goal>;
export interface GoalTrigger {
  id: string;
  goalId: string;
  kind: T2.GoalTriggerKind;
  config: T5.GoalTriggerConfig;
  hasSecret: boolean;
  enabled: boolean;
  path: string | null;
  address: string | null;
  emailConfigured?: boolean;
  createdAt: string;
  updatedAt: string;
}
export type NetworkPolicyPage = B.Page<"networkPolicies", T5.NetworkPolicy>;
export interface OrganizationInvitationResponse {
  invitation: T5.OrganizationInvitation;
  delivery: "emailed" | "link";
}
export interface OrganizationSettingValues {
  readonly context?: T5.OrganizationSettingsContext;
  ssoRequired?: boolean;
  actionRecording?: boolean;
  inactiveComputerDays?: number;
  modelAllowlist?: { enabled: boolean; models: string[] };
  mcpAllowlist?: { enabled: boolean; servers: string[] };
  skillSharing?: boolean;
  proactiveDailyRuns?: number;
  modelSelection?: boolean;
}
export interface PersonLearningReview {
  canReview: boolean;
  autoApprove: boolean | null;
  approved: number;
  modelProblem?: string;
  spaces: T5.LearningSpace[];
}
export interface PublishedTeamBot {
  teamBot: TeamBot;
  sharedApps: SharedAppsAfterChange;
}
export interface ReviewerGuidanceReplay {
  sample: number;
  reviewed: number;
  agreed: number;
  letThroughDenied: number;
  askedAllowed: number;
  unreviewed: number;
  withoutRequest: number;
  skippedSafety: number;
  rows: ReviewerGuidanceReplayRow[];
}
export interface SharedUseRequest {
  id: string;
  botId: string;
  botName: string;
  ownerUserId: string | null;
  serverId: string;
  title: string;
  proposed: T4.SharedUseApproval;
  current: T4.SharedUseApproval | null;
  reason: "publish" | "trigger" | "grant" | "refused_call";
  requestedBy: string;
  status: string;
  createdAt: string;
}
export type TaskResponse = B.Wrap<"task", Task>;
export interface UpdateBotResponse {
  bot: T4.Bot;
  sharedApps?: SharedAppsAfterChange;
}
export interface GoalTriggerResponse {
  trigger: GoalTrigger;
  sharedApps?: SharedAppsAfterChange;
}
export type GoalTriggerWithSecret = GoalTriggerResponse & {
  secret: string | null;
};
export type OrganizationSettings = Required<OrganizationSettingValues>;
