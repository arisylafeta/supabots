/**
 * Compile-time `hc<DomainRoutes>` phantom-Schema verification & drift detection.
 *
 * Proves that pure-port chained domain routers under `server/src/transport/routes/`
 * preserve non-empty Hono Schema `S` so `hc<DomainRoutes>` infers concrete
 * 200/201 DTO field types (never widening to `any`, `unknown`, or `JSONValue`)
 * AND rejects invalid property accesses / request payloads at compile time.
 */
import type { hc, InferRequestType, InferResponseType } from "hono/client";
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

type IsAny<T> = 0 extends 1 & T ? true : false;
type IsUnknown<T> = unknown extends T
  ? [T] extends [unknown]
    ? true
    : false
  : false;
type AssertExact<Actual, Expected> =
  IsAny<Actual> extends true
    ? false
    : IsUnknown<Actual> extends true
      ? false
      : [Actual] extends [Expected]
        ? [Expected] extends [Actual]
          ? true
          : false
        : false;
type AssertAssign<Actual, Expected> =
  IsAny<Actual> extends true
    ? false
    : IsUnknown<Actual> extends true
      ? false
      : [Actual] extends [Expected]
        ? true
        : false;

type BotsClient = ReturnType<typeof hc<BotsRoutes>>;
type ModelsClient = ReturnType<typeof hc<ModelsRoutes>>;
type MemoryClient = ReturnType<typeof hc<MemoryRoutes>>;
type CapClient = ReturnType<typeof hc<CapabilitiesRoutes>>;
type TasksClient = ReturnType<typeof hc<TasksRoutes>>;
type GoalsClient = ReturnType<typeof hc<GoalsRoutes>>;

type BotsListRes = InferResponseType<BotsClient["bots"]["$get"], 200>;
type BotGetRes = InferResponseType<BotsClient["bots"][":botId"]["$get"], 200>;
type BotCreateReq = InferRequestType<BotsClient["bots"]["$post"]>["json"];
type ModelsRes = InferResponseType<
  ModelsClient["model-catalogue"]["$get"],
  200
>;
type AiConnRes = InferResponseType<ModelsClient["ai-connection"]["$get"], 200>;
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
type MemoriesRes = InferResponseType<
  MemoryClient["people"][":personId"]["memories"]["$get"],
  200
>;
type GoalsRes = InferResponseType<GoalsClient["goals"]["$get"], 200>;
type TasksRes = InferResponseType<TasksClient["tasks"]["$get"], 200>;
type CapabilitiesRes = InferResponseType<
  CapClient["capabilities"]["$get"],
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

type ExpectAll<T extends readonly true[]> = T;

export type _ConcreteDtoTypeTests = ExpectAll<[
  // Bots: concrete DTO fields, never unknown/JSONValue
  AssertExact<BotsListRes["bots"][number]["id"], string>,
  AssertExact<BotsListRes["bots"][number]["name"], string>,
  AssertExact<BotGetRes["bot"]["visibility"], "public" | "private">,
  AssertExact<BotGetRes["bot"]["isolated"], boolean>,
  AssertExact<BotCreateReq["visibility"], "public" | "private">,
  // Models: full catalogue shape preserved (not collapsed to { choosable; listed })
  AssertExact<ModelsRes["provider"], string>,
  AssertExact<ModelsRes["default"], string>,
  AssertExact<ModelsRes["models"][number]["id"], string>,
  AssertExact<ModelsRes["choosable"], boolean>,
  AssertExact<ModelsRes["listed"], boolean>,
  AssertExact<AiConnRes["ready"], boolean>,
  // Core platform domains: concrete nested DTO properties
  AssertExact<DeploymentRes["edition"], "team" | "personal">,
  AssertExact<MeOrgsRes["organizations"][number]["slug"], string>,
  AssertExact<OrgSettingsRes["ssoRequired"], boolean>,
  AssertExact<OrgSettingsRes["modelAllowlist"]["enabled"], boolean>,
  AssertExact<MemoriesRes["memories"][number]["content"], string>,
  AssertExact<MemoriesRes["memories"][number]["enabled"], boolean>,
  AssertExact<GoalsRes["goals"][number]["botId"], string>,
  AssertExact<TasksRes["tasks"][number]["botId"], string>,
  AssertExact<TasksRes["tasks"][number]["conversationId"], string>,
  AssertAssign<CapabilitiesRes["capabilities"][number]["id"], string>,
  AssertExact<CapabilitiesRes["capabilities"][number]["default"], boolean>,
  AssertExact<ApprovalRulesRes["approvalRules"][number]["toolRef"], string>,
  AssertExact<CredentialsRes["credentials"][number]["provider"], string>,
  AssertExact<ModelKeyRes["set"], boolean>,
  AssertExact<VoiceRes["transport"], "webrtc" | "websocket">,
  AssertExact<InstructionsRes["instructions"], string>,
  AssertExact<ReviewerGuidanceRes["guidance"], string | null>,
  AssertExact<TeamsRes["canCreate"], boolean>,
  AssertExact<LearningGoneRes["detail"], string>,
]>;

// Negative drift-detection assertions: prove invalid field access & payloads fail compilation
export function _driftDetectionGuards(
  bot: BotGetRes["bot"],
  catalogue: ModelsRes,
  memory: MemoriesRes["memories"][number],
) {
  // @ts-expect-error — nonexistent Bot field must fail compile-time check
  const _badBotField: string = bot.nonExistentServerField;
  // @ts-expect-error — invalid visibility literal must fail compile-time check
  const _badVis: "invalid_visibility" = bot.visibility;
  // @ts-expect-error — nonexistent ModelCatalogue field must fail compile-time check
  const _badModelField: string = catalogue.notOnCatalogue;
  // @ts-expect-error — Memory.enabled is boolean, not number
  const _badMemType: number = memory.enabled;
  return [_badBotField, _badVis, _badModelField, _badMemType];
}
