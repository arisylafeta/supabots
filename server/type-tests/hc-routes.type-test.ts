/**
 * Compile-time `hc<DomainRoutes>` phantom-Schema verification.
 *
 * Proves that pure-port chained domain routers under `server/src/transport/routes/`
 * preserve non-empty Hono Schema `S` so `hc<DomainRoutes>` infers concrete
 * 200/201 response payload types (never widening to `unknown` / `Record<string, never>`)
 * without pulling Drizzle/Pi-AI implementation graphs into client typechecking.
 */
import { hc, type InferResponseType } from "hono/client";
import type { ApprovalsOrgRoutes } from "../src/transport/routes/approvals-org.routes";
import type { BotsRoutes } from "../src/transport/routes/bots.routes";
import type { CapabilitiesRoutes } from "../src/transport/routes/capabilities.routes";
import type { CredentialsRoutes } from "../src/transport/routes/credentials.routes";
import type { DeploymentRoutes } from "../src/transport/routes/deployment.routes";
import type { GoalsRoutes } from "../src/transport/routes/goals.routes";
import type { LearningGoneAdminRoutes } from "../src/transport/routes/learning-gone-admin.routes";
import type { MeOrgsRoutes } from "../src/transport/routes/me-orgs.routes";
import type { MemoryRoutes } from "../src/transport/routes/memory.routes";
import type { ModelsRoutes } from "../src/transport/routes/models.routes";
import type { OrgSettingsRoutes } from "../src/transport/routes/org-settings.routes";
import type { PeoplePrefsRoutes } from "../src/transport/routes/people-prefs.routes";
import type { ReviewerGuidanceRoutes } from "../src/transport/routes/reviewer-guidance.routes";
import type { TasksRoutes } from "../src/transport/routes/tasks.routes";
import type { TeamsRoutes } from "../src/transport/routes/teams.routes";
import type { VoiceTelemetryRoutes } from "../src/transport/routes/voice-telemetry.routes";

type AssertTrue<T extends true> = T;
type HasKey<T, K extends PropertyKey> = K extends keyof T ? true : false;

type BotsListRes = InferResponseType<
  ReturnType<typeof hc<BotsRoutes>>["bots"]["$get"],
  200
>;
type BotGetRes = InferResponseType<
  ReturnType<typeof hc<BotsRoutes>>["bots"][":botId"]["$get"],
  200
>;
type DeploymentRes = InferResponseType<
  ReturnType<typeof hc<DeploymentRoutes>>["deployment"]["$get"],
  200
>;
type MeOrgsRes = InferResponseType<
  ReturnType<typeof hc<MeOrgsRoutes>>["organizations"]["$get"],
  200
>;
type OrgSettingsRes = InferResponseType<
  ReturnType<typeof hc<OrgSettingsRoutes>>["settings"]["$get"],
  200
>;
type ModelsRes = InferResponseType<
  ReturnType<typeof hc<ModelsRoutes>>["model-catalogue"]["$get"],
  200
>;
type MemoriesRes = InferResponseType<
  ReturnType<typeof hc<MemoryRoutes>>["people"][":personId"]["memories"]["$get"],
  200
>;
type GoalsRes = InferResponseType<
  ReturnType<typeof hc<GoalsRoutes>>["goals"]["$get"],
  200
>;
type TasksRes = InferResponseType<
  ReturnType<typeof hc<TasksRoutes>>["tasks"]["$get"],
  200
>;
type CapabilitiesRes = InferResponseType<
  ReturnType<typeof hc<CapabilitiesRoutes>>["capabilities"]["$get"],
  200
>;
type ApprovalRulesRes = InferResponseType<
  ReturnType<typeof hc<ApprovalsOrgRoutes>>["approval-rules"]["$get"],
  200
>;
type CredentialsRes = InferResponseType<
  ReturnType<typeof hc<CredentialsRoutes>>["credentials"]["$get"],
  200
>;
type ModelKeyRes = InferResponseType<
  ReturnType<typeof hc<CredentialsRoutes>>["model-key"]["$get"],
  200
>;
type VoiceRes = InferResponseType<
  ReturnType<typeof hc<VoiceTelemetryRoutes>>["voice-configuration"]["$get"],
  200
>;
type InstructionsRes = InferResponseType<
  ReturnType<
    typeof hc<PeoplePrefsRoutes>
  >["people"][":personId"]["instructions"]["$get"],
  200
>;
type ReviewerGuidanceRes = InferResponseType<
  ReturnType<typeof hc<ReviewerGuidanceRoutes>>["reviewer-guidance"]["$get"],
  200
>;
type TeamsRes = InferResponseType<
  ReturnType<typeof hc<TeamsRoutes>>["teams"]["$get"],
  200
>;
type LearningGoneRes = InferResponseType<
  ReturnType<
    typeof hc<LearningGoneAdminRoutes>
  >["settings"]["learning"]["$get"],
  410
>;

export type _TypeTests = [
  AssertTrue<HasKey<BotsListRes, "bots">>,
  AssertTrue<HasKey<BotGetRes, "bot">>,
  AssertTrue<HasKey<DeploymentRes, "edition">>,
  AssertTrue<HasKey<MeOrgsRes, "organizations">>,
  AssertTrue<HasKey<OrgSettingsRes, "ssoRequired">>,
  AssertTrue<HasKey<ModelsRes, "choosable">>,
  AssertTrue<HasKey<MemoriesRes, "memories">>,
  AssertTrue<HasKey<GoalsRes, "goals">>,
  AssertTrue<HasKey<TasksRes, "tasks">>,
  AssertTrue<HasKey<CapabilitiesRes, "capabilities">>,
  AssertTrue<HasKey<ApprovalRulesRes, "approvalRules">>,
  AssertTrue<HasKey<CredentialsRes, "credentials">>,
  AssertTrue<HasKey<ModelKeyRes, "set">>,
  AssertTrue<HasKey<VoiceRes, "transport">>,
  AssertTrue<HasKey<InstructionsRes, "instructions">>,
  AssertTrue<HasKey<ReviewerGuidanceRes, "guidance">>,
  AssertTrue<HasKey<TeamsRes, "teams">>,
  AssertTrue<HasKey<LearningGoneRes, "detail">>,
];
