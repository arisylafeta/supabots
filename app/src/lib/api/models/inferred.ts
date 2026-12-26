/**
 * Zero-codegen DTO types derived directly from chained Hono server routers
 * (`hc<DomainRoutes>` + `InferResponseType` / `InferRequestType`) and canonical
 * server Zod 4 schemas (`@server-schemas`). Any server contract drift breaks
 * compilation here immediately.
 */
import type { BotBrowserApiState } from "@openbot/shared/bot-browser";
import type {
  BrowserChallenge,
  ComputerControlState,
} from "@openbot/shared/computer-control";
import type {
  BrowserApiState,
  BrowserOpenResponse,
  LauncherState,
  RealBrowserOpenResponse,
} from "@openbot/shared/openbot-browser";
import type { RecordingRow } from "@openbot/shared/recorder-api";
import type { UserPreferences } from "@openbot/shared/user-preferences";
import type { VoiceSessionRecord } from "@openbot/shared/voice-session";
import type { AppAccessRoutes } from "@server-routes/app-access.routes";
import type { ApprovalsOrgRoutes } from "@server-routes/approvals-org.routes";
import type { AppsRoutes } from "@server-routes/apps.routes";
import type { BotGrantsRoutes } from "@server-routes/bot-grants.routes";
import type { BotsRoutes } from "@server-routes/bots.routes";
import type { CapabilitiesRoutes } from "@server-routes/capabilities.routes";
import type { CheckInsRoutes } from "@server-routes/check-ins.routes";
import type { CredentialsRoutes } from "@server-routes/credentials.routes";
import type { DeploymentRoutes } from "@server-routes/deployment.routes";
import type { GoalTriggersRoutes } from "@server-routes/goal-triggers.routes";
import type { MeOrgsRoutes } from "@server-routes/me-orgs.routes";
import type { MemoryRoutes } from "@server-routes/memory.routes";
import type { ModelsRoutes } from "@server-routes/models.routes";
import type { OrgSettingsRoutes } from "@server-routes/org-settings.routes";
import type { PasswordsRoutes } from "@server-routes/passwords.routes";
import type { SkillsRoutes } from "@server-routes/skills.routes";
import type { TasksRoutes } from "@server-routes/tasks.routes";
import type { TeamBotsRoutes } from "@server-routes/team-bots.routes";
import type { TeamsRoutes } from "@server-routes/teams.routes";
import type * as S from "@server-schemas";
import type { hc, InferRequestType, InferResponseType } from "hono/client";
import type { z } from "zod";
import type { Page } from "./base";

type BotsC = ReturnType<typeof hc<BotsRoutes>>;
type ModelsC = ReturnType<typeof hc<ModelsRoutes>>;
type MemoryC = ReturnType<typeof hc<MemoryRoutes>>;
type DepC = ReturnType<typeof hc<DeploymentRoutes>>;
type MeOrgsC = ReturnType<typeof hc<MeOrgsRoutes>>;
type OrgSetC = ReturnType<typeof hc<OrgSettingsRoutes>>;
type CapC = ReturnType<typeof hc<CapabilitiesRoutes>>;
type CredC = ReturnType<typeof hc<CredentialsRoutes>>;
type TasksC = ReturnType<typeof hc<TasksRoutes>>;
type TeamsC = ReturnType<typeof hc<TeamsRoutes>>;
type AppOrgC = ReturnType<typeof hc<ApprovalsOrgRoutes>>;
type AppsC = ReturnType<typeof hc<AppsRoutes>>;
type AppAccC = ReturnType<typeof hc<AppAccessRoutes>>;
type GrantsC = ReturnType<typeof hc<BotGrantsRoutes>>;
type TrigC = ReturnType<typeof hc<GoalTriggersRoutes>>;
type SkillsC = ReturnType<typeof hc<SkillsRoutes>>;
type PassC = ReturnType<typeof hc<PasswordsRoutes>>;
type CheckC = ReturnType<typeof hc<CheckInsRoutes>>;
type TeamBotC = ReturnType<typeof hc<TeamBotsRoutes>>;

export type ActionKind = z.infer<typeof S.actionKindSchema>;
export type RuleBehaviour = z.infer<typeof S.ruleBehaviourSchema>;
export type HostCmdPolicy = z.infer<typeof S.hostCmdPolicySchema>;
export type AssignableRole = z.infer<typeof S.roleEnum>;
export type UpdateRoute = "all" | z.infer<typeof S.transportEnum>[];

export type BotPage = InferResponseType<BotsC["bots"]["$get"], 200>;
export type BotResponse = InferResponseType<
  BotsC["bots"][":botId"]["$get"],
  200
>;
export type Bot = BotResponse["bot"];
export type BotVisibility = Bot["visibility"];
export type UpdateBotResponse = InferResponseType<
  BotsC["bots"][":botId"]["$patch"],
  200
>;
export type CreateBotRequest = InferRequestType<BotsC["bots"]["$post"]>["json"];
export type UpdateBotRequest = InferRequestType<
  BotsC["bots"][":botId"]["$patch"]
>["json"];
export type UpdateBotAvatarRequest = InferRequestType<
  BotsC["bots"][":botId"]["avatar"]["$patch"]
>["json"];
export type BotNotify = z.infer<typeof S.botNotifySchema>;
export type BotLifecycle = z.infer<typeof S.botLifecycleSchema>;
export type BotHandoff = z.infer<typeof S.botHandoffSchema>["handoff"];
export type BotResetCounts = z.infer<
  typeof S.botResetResponseSchema
>["deleted"];

export type ModelCatalogue = InferResponseType<
  ModelsC["model-catalogue"]["$get"],
  200
>;
export type ModelOption = ModelCatalogue["models"][number];
export type ModelChoice = InferResponseType<
  ModelsC["people"][":personId"]["model-choices"][":conversationId"]["$get"],
  200
>;
export type AiConnection = InferResponseType<
  ModelsC["ai-connection"]["$get"],
  200
>;
export type AiConnectionInput = InferRequestType<
  ModelsC["ai-connection"]["$put"]
>["json"];
export type AiConnectionProvider = NonNullable<AiConnection["provider"]>;
export type AiConnectionLogin = NonNullable<AiConnection["login"]>;
export type LinkedAccountProvider = InferResponseType<
  ModelsC["linked-account-providers"]["$get"],
  200
>["linkedAccountProviders"][number];

export type MemoryPage = InferResponseType<
  MemoryC["people"][":personId"]["memories"]["$get"],
  200
>;
export type Memory = MemoryPage["memories"][number];
export type MemorySource = InferResponseType<
  MemoryC["people"][":personId"]["memory-sources"]["$get"],
  200
>["sources"][number];
export type MemorySourceTool = InferResponseType<
  MemoryC["bots"][":botId"]["memory-source-tools"]["$get"],
  200
>["tools"][number];
export type CreateMemoryRequest = InferRequestType<
  MemoryC["people"][":personId"]["memories"]["$post"]
>["json"];
export type UpdateMemoryRequest = InferRequestType<
  MemoryC["people"][":personId"]["memories"][":memoryId"]["$patch"]
>["json"];
export type CreateMemorySourceRequest = InferRequestType<
  MemoryC["people"][":personId"]["memory-sources"]["$post"]
>["json"];

export type Deployment = InferResponseType<DepC["deployment"]["$get"], 200>;
export type MinimumClients = NonNullable<Deployment["minimumClients"]>;

export type Organization = InferResponseType<
  MeOrgsC["organizations"]["$get"],
  200
>["organizations"][number];
export type OrganizationMember = z.infer<typeof S.orgMemberSchema>;
export type OrganizationSettings = InferResponseType<
  OrgSetC["settings"]["$get"],
  200
>;
export type OrganizationSettingsContext = OrganizationSettings["context"];
export type OrganizationSettingsContextComputerMode = NonNullable<
  OrganizationSettingsContext["computerMode"]
>;
export type OrganizationSettingValues = Partial<OrganizationSettings>;
export type SetupChecklist = InferResponseType<
  OrgSetC["setup-checklist"]["$get"],
  200
>;

export type CapabilityPage = InferResponseType<
  CapC["capabilities"]["$get"],
  200
>;
export type Capability = CapabilityPage["capabilities"][number];
export type CapabilityId = Capability["id"];
export type PersonCapabilities = InferResponseType<
  CapC["people"][":personId"]["capabilities"]["$get"],
  200
>;
export type UpdateCapabilityRequest = InferRequestType<
  CapC["capabilities"][":capabilityId"]["$patch"]
>["json"];

export type Credential = InferResponseType<
  CredC["credentials"]["$get"],
  200
>["credentials"][number];
export type CredentialInput = InferRequestType<
  CredC["credentials"]["$post"]
>["json"];

export type TaskResponse = InferResponseType<
  TasksC["tasks"][":taskId"]["$get"],
  200
>;
export type Task = TaskResponse["task"];
export type TeamPage = InferResponseType<TeamsC["teams"]["$get"], 200>;
export type Team = TeamPage["teams"][number];
export type ApprovalRule = InferResponseType<
  AppOrgC["approval-rules"]["$get"],
  200
>["approvalRules"][number];
export type ApprovalSettings = InferResponseType<
  AppOrgC["approval-settings"]["$get"],
  200
>;
export type ApprovalActionKinds = ApprovalSettings["actionKinds"];
export type UpdateApprovalSettingsRequest = InferRequestType<
  AppOrgC["approval-settings"]["$patch"]
>["json"];
export type ApprovalRuleInput = InferRequestType<
  AppOrgC["approval-rules"]["$post"]
>["json"];
export type ApprovalRuleChange = InferRequestType<
  AppOrgC["approval-rules"][":approvalRuleId"]["$patch"]
>["json"];
export type ApprovalPreferences = z.infer<typeof S.approvalPreferencesSchema>;

export type AddAppByAddress = Extract<
  z.infer<typeof S.createAppInputSchema>,
  { from: "address" }
>;
export type AddAppFromDirectory = Extract<
  z.infer<typeof S.createAppInputSchema>,
  { from: "directory" }
>;
export type AppError = z.infer<typeof S.clientErrorInputSchema>;
export type AppErrorSource = AppError["source"];
export type AuditEvent = z.infer<typeof S.auditEventSchema>;
export type ComputerPage = z.infer<typeof S.computersPageSchema>;
export type Computer = ComputerPage["computers"][number];
export type CreateGoalRequest = z.infer<typeof S.createGoalInputSchema>;
export type UpdateGoalRequest = Partial<
  Omit<CreateGoalRequest, "botId" | "conversationId">
>;
export type CreateRoutineRequest = z.infer<typeof S.createRoutineInputSchema>;
export type UpdateRoutineRequest = Partial<
  Pick<CreateRoutineRequest, "title" | "instruction" | "cron" | "timezone">
>;
export type Delivery = z.infer<typeof S.deliverySchema>;
export type Destination = z.infer<typeof S.destinationSchema>;
export type Device = z.infer<typeof S.deviceSchema>;
export type Person = z.infer<typeof S.personSchema>;
export type OnboardingStatus = NonNullable<Person["onboarding"]>;
export type GetPersonResponse = z.infer<typeof S.getPersonResSchema>;
export type Goal = z.infer<typeof S.goalSchema>;
export type GoalPage = Page<"goals", Goal>;
export type GoalSubscription = Goal["subscriptions"][number];
export type GoalRun = z.infer<typeof S.goalRunSchema>;
export type IdentityProvider = z.infer<typeof S.identityProviderSchema>;
export type NotificationTransportOption = z.infer<
  typeof S.transportOptionSchema
>;
export type ReviewerGuidanceReplaySample = z.infer<
  typeof S.reviewerReplaySampleSchema
>;
export type Routine = z.infer<typeof S.routineSchema>;
export type RoutinePage = Page<"routines", Routine>;
export type RoutineRun = z.infer<typeof S.routineRunSchema>;
export type RoutineRunPage = Page<"runs", RoutineRun>;
export type Skill = z.infer<typeof S.skillSchema>;
export type SkillPage = Page<"skills", Skill>;
export type SkillInput = z.infer<typeof S.replaceSkillInputSchema>;

// Derived from chained plugin/trigger/team-bot domain routers via hc<DomainRoutes>
export type App = InferResponseType<AppsC["apps"][":appId"]["$get"], 200>;
export type AppTool = App["tools"][number];
export type AppTeamGrants = InferResponseType<
  AppsC["apps"][":appId"]["team-grants"]["$get"],
  200
>;
export type AppTeamGrantsInput = AppTeamGrants;
export type SkillTeamGrants = AppTeamGrants;
export type SkillTeamGrantsInput = AppTeamGrants;
export type AppAccessRequest = InferResponseType<
  AppAccC["app-access-requests"]["$get"],
  200
>["appAccessRequests"][number];
export type AppAccessApproval = InferResponseType<
  AppAccC["app-access-requests"][":appAccessRequestId"]["approve"]["$post"],
  200
>;
export type BotGrant = InferResponseType<
  GrantsC["bots"][":botId"]["grants"]["$get"],
  200
>["grants"][number];
export type BotApp = InferResponseType<
  GrantsC["bots"][":botId"]["apps"][":appId"]["$get"],
  200
>;
export type GithubEventSource = InferResponseType<
  TrigC["github-event-sources"]["$get"],
  200
>["githubEventSources"][number];
export type AppSetup = InferResponseType<SkillsC["app-setup"]["$get"], 200>;
export type ShortenedToolNames = InferResponseType<
  SkillsC["shortened-tool-names"]["$get"],
  200
>;
export type AppDirectoryEntry = InferResponseType<
  SkillsC["app-directory"]["$get"],
  200
>["entries"][number];
export type CatalogueAppEntry = Extract<
  AppDirectoryEntry,
  { source: "catalogue" }
>;
export type DirectoryAppEntry = Extract<
  AppDirectoryEntry,
  { source: "directory" }
>;
export type GiveableApp = InferResponseType<
  SkillsC["people"][":personId"]["giveable-apps"]["$get"],
  200
>["apps"][number];
export type SavedLogin = InferResponseType<
  PassC["people"][":personId"]["saved-logins"]["$get"],
  200
>["savedLogins"][number];
export type SignInRequest = InferResponseType<
  PassC["people"][":personId"]["sign-in-requests"]["$get"],
  200
>["signInRequests"][number];
export type CheckInPage = InferResponseType<CheckC["check-ins"]["$get"], 200>;
export type CheckIn = CheckInPage["checkIns"][number];
export type LastCheckIn = NonNullable<CheckIn["lastRun"]>;
export type CheckInItem = InferResponseType<
  CheckC["check-in-items"]["$get"],
  200
>["checkInItems"][number];
export type CheckInRunAnswer = InferResponseType<
  CheckC["check-ins"][":checkInId"]["run"]["$post"],
  200
>;
export type TeamBot = InferResponseType<
  TeamBotC["team-bots"][":botId"]["$get"],
  200
>["teamBot"];
export type PublishedTeamBot = InferResponseType<
  TeamBotC["team-bots"][":botId"]["$put"],
  200
>;
export type SharedAppsAfterChange = PublishedTeamBot["sharedApps"];
export type SharedApp = SharedAppsAfterChange["approved"][number];

// Canonical @openbot/shared/* contracts (zero client hand-copies)
export type BrowserRecorderReport = LauncherState;
export type BotBrowser = BotBrowserApiState;
export type PersonBrowser = BrowserApiState;
export type PersonBrowserWindowOpened = BrowserOpenResponse;
export type PersonRealBrowserOpened = RealBrowserOpenResponse;
export type ComputerChallenge = BrowserChallenge;
export type ComputerControl = ComputerControlState;
export type Preferences = UserPreferences;
export type UpdatePreferencesRequest = Partial<
  Omit<Preferences, "noticesDue" | "starterTourChannelId" | "narration">
> & { narration?: "on" | "off" };
export type Recording = RecordingRow;
export type VoiceSession = Omit<VoiceSessionRecord, "channelId"> & {
  conversationId: string;
};
export type VoiceSessionPage = Page<"sessions", VoiceSession>;
export type ComputerActionResult = S.ActionResult;
export type ComputerCommandResult = S.RunCommandResult;
export type ComputerFileEntry = S.WorkspaceEntry;
export type ComputerFrame = S.ScreenshotResult;
export type ComputerNavigation = S.NavigateResult;
export type ComputerSnapshot = S.SnapshotResult;
export type HostAccessGrant = S.HostAccessGrant;
export type HostAccessOperation = S.HostAccessDesktopOperation;
