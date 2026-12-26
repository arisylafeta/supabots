import type {
  LearningTarget,
  PersonalLearnedSkill,
} from "@openbot/shared/learning";
import type * as B from "./base";
import type * as I from "./inferred";

export type Attachment = {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
};
export type ConversationGrant = {
  id: string;
  threadId: string;
  botId: string;
  toolRef: string;
  effect: string;
  scope: string;
  account?: string;
  kind?: I.ActionKind;
  createdAt: string;
};
export type ConversationMember = {
  kind: "bot" | "person";
  id: string;
  name: string | null;
  email?: string;
  creator?: boolean;
};
export type ConversationWork = {
  kind: "handoff" | "routine";
  key: string;
  botId: string;
  botName: string | null;
  since: string;
  routineId?: string;
};
export type Conversation = {
  id: string;
  name: string;
  botIds: string[];
  threadId: string;
  active: boolean;
  lastMessageAt: string | null;
  work?: ConversationWork[];
};
export type ConversationMessage = {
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
  files?: Attachment[];
};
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
  work: ConversationWork[];
  busy?: boolean;
};
export type QuestionPart = {
  header: string;
  question: string;
  options?: string[];
};
export type Question = {
  id: string;
  botId: string;
  conversationBotId: string;
  threadId: string;
  channelId?: string;
  question: string;
  why?: string;
  parts?: QuestionPart[];
  createdAt: string;
};
export type Reaction = {
  messageId: string;
  agentId: string;
  emoji: string;
  createdAt: string;
};
export type BotActivityItemKind =
  | "routine"
  | "responsibility"
  | "handoff"
  | "approval"
  | "question"
  | "follow_up";
export type BotActivityItem = {
  id: string;
  kind: BotActivityItemKind;
  title: string;
  detail: string | null;
  status: string;
  at: string;
  channelId: string | null;
  needsYou: boolean;
  stoppable: boolean;
  cancellable: boolean;
};
export type BotActivity = Record<
  "inProgress" | "scheduled" | "onDemand" | "completed",
  BotActivityItem[]
>;
export type BotAttention = {
  botId: string;
  name: string;
  questions: number;
  approvals: number;
  handoffs: number;
  unread: number;
  paused: boolean;
  notify: I.BotNotify;
  items: number;
  tasks: { needsInput: number; ready: number; failed: number };
  waitingIn: string | null;
};
export type BotAttentionPage = B.Page<"attention", BotAttention> & {
  lastPingId: string | null;
};
export type CreateCheckInRequest = {
  botId: string;
  conversationId: string;
  focus?: string;
  subject?: string;
  sourceLink?: string | null;
  intervalMinutes?: number;
  enabled?: boolean;
};
export type UpdateCheckInRequest = Pick<
  CreateCheckInRequest,
  "focus" | "intervalMinutes" | "enabled"
>;
export type GoalTriggerFilter = {
  eventTypes?: string[];
  field?: { path: string; equals: string };
};
export type GoalTriggerKind =
  | "webhook"
  | "github"
  | "linear"
  | "sentry"
  | "pagerduty"
  | "email"
  | "slack";
export type GoalTriggerConfig =
  | {
      kind: "webhook" | "linear" | "sentry" | "pagerduty";
      filter?: GoalTriggerFilter;
    }
  | { kind: "github"; repository?: string; filter?: GoalTriggerFilter }
  | { kind: "email"; allowedSenders?: string[]; filter?: GoalTriggerFilter }
  | {
      kind: "slack";
      teamId: string;
      mode: "mention" | "phrase" | "reaction" | "message";
      phrases?: string[];
      reactions?: string[];
      channels?: string[];
    };
export type GoalTrigger = {
  id: string;
  goalId: string;
  kind: GoalTriggerKind;
  config: GoalTriggerConfig;
  hasSecret: boolean;
  enabled: boolean;
  path: string | null;
  address: string | null;
  emailConfigured?: boolean;
  createdAt: string;
  updatedAt: string;
};
export type GoalTriggerResponse = {
  trigger: GoalTrigger;
  sharedApps?: I.SharedAppsAfterChange;
};
export type GoalTriggerWithSecret = GoalTriggerResponse & {
  secret: string | null;
};
export type TaskSteer = { text: string; at: string };
export type TaskTurn = {
  askId: string;
  startedAt: string;
  endedAt: string;
  workedSeconds: number;
  runs: number;
  model: string | null;
};
export type InvitationSender = { name: string | null; email: string };
export type Invitation = {
  id: string;
  organization: { id: string; slug: string; name: string };
  role: I.AssignableRole;
  status: string;
  invitedBy: InvitationSender;
  createdAt: string;
  expiresAt: string;
};
export type OrganizationInvitation = {
  id: string;
  email: string;
  role: I.AssignableRole;
  status: string;
  invitedBy: InvitationSender;
  createdAt: string;
  expiresAt: string;
};
export type OrganizationInvitationResponse = {
  invitation: OrganizationInvitation;
  delivery: "emailed" | "link";
};
export type LinkedAccount = {
  id: string;
  provider: "slack" | "github";
  title: string;
  handle: string | null;
  status: string;
  createdAt: string;
};
export type GitHubAuthorization = {
  provider: "github";
  authorizationUrl: string;
};
export type SlackLinkCode = {
  provider: "slack";
  code: string;
  expiresAt: string;
  instruction: string;
};
export type SkillSharingOutcomeSharing = "requested" | "approved" | "declined";
export type SkillSharingOutcome = {
  skillName: string;
  sharing: SkillSharingOutcomeSharing;
};
export type SkillSharingRequest = {
  id: string;
  personId: string;
  name: string;
  skillName: string;
  requestedAt: string;
};
export type LearnedSkill = {
  name: string;
  description: string;
  files: { path: string; text: string | null }[];
  recordings?: { id: string; title: string | null; available: boolean }[];
};
export type LearningAutomatic = {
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
};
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
export type LearningEvidenceList = { evidence: LearningEvidence[] };
export type LearningProposal = {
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
};
export type LearningProposalDetail = LearningProposal & {
  files: { path: string; content: string }[];
  insights: { id: string; statement: string; impact: string }[];
};
export type LearningReview = {
  proposalId: string;
  operation: "add" | "update" | "remove";
  status: "approved" | "rejected";
  publishedSkillId: string | null;
};
export type LearningRun = {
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
};
export type LearningSettings = {
  enabled: boolean;
  defaultTarget: LearningTarget | null;
  bots: Record<string, LearningTarget | null>;
  personalReview: "admins" | "people";
};
export type UpdateLearningSettingsRequest = Partial<LearningSettings>;
export type LearningConfiguration = {
  settings: LearningSettings;
  automatic: LearningAutomatic | null;
  organizationSpaceId?: string | null;
};
export type LearningPerson = {
  personId: string;
  name: string;
  containerId: string;
  proposals: LearningProposal[] | null;
};
export type LearningSpace = {
  containerId: string;
  kind: "recordings" | "conversations";
  label: string;
  proposals: LearningProposal[] | null;
  latestRun: LearningRun | null;
  unavailable?: "learning-off";
};
export type PersonLearning = {
  mode: "closed" | "open" | "choose";
  sharingAllowed: boolean;
  autoApprove: boolean | null;
  skills: PersonalLearnedSkill[] | null;
  unavailable?: "off" | "unavailable";
};
export type PersonLearningChoices = Pick<
  PersonLearning,
  "mode" | "autoApprove"
>;
export type PersonLearningReview = {
  canReview: boolean;
  autoApprove: boolean | null;
  approved: number;
  modelProblem?: string;
  spaces: LearningSpace[];
};
export type RecordingSkill = {
  containerId: string;
  proposal: LearningProposal;
};
export type RecordingTitles = {
  recordings: { id: string; title: string | null }[];
};
