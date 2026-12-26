import { Hono } from "hono";
import {
  batchSetCapabilities,
  hasEnterpriseControls,
  isSsoRequiredActive,
  readCallerCapabilities,
  readEnterpriseComputerActions,
  readEnterpriseModelUsage,
  readEnterpriseOverview,
  stopEnterpriseInactiveComputers,
  stopEnterpriseMemberComputers,
  updateEnterpriseSetting,
} from "../admin/enterprise-service";
import { createAgentOps } from "../agents/direct-helpers";
import { deploymentCanIsolate } from "../agents/isolation";
import { upgradeWebSocket } from "../channels/socket";
import { parseCredentialInput } from "../credentials";
import { afterExposureChange } from "../plugins/exposure-change";
import { setupRows } from "../setup/checklist";
import { createDirectVoiceService } from "../voice/direct-service";
import type { TransportDeps } from "./deps";
import type { OpenApiRouterMount } from "./openapi";
import {
  createOrgRequireUser,
  type OrgEnv,
  problem,
  resolveOrganization,
} from "./org";
import { createAppAccessRoutes } from "./routes/app-access.routes";
import { createApprovalsOrgRoutes } from "./routes/approvals-org.routes";
import { createApprovalsPersonRoutes } from "./routes/approvals-person.routes";
import { createApprovalsPersonRulesRoutes } from "./routes/approvals-person-rules.routes";
import { createAppsRoutes } from "./routes/apps.routes";
import { createAttachmentsRoutes } from "./routes/attachments.routes";
import { createAuditIdpRoutes } from "./routes/audit-idp.routes";
import { createBotComponentsRoutes } from "./routes/bot-components.routes";
import { createBotGrantsRoutes } from "./routes/bot-grants.routes";
import { createBotLifecycleTransportRoutes } from "./routes/bot-lifecycle.routes";
import { createBotsRoutes } from "./routes/bots.routes";
import { createBoundariesRoutes } from "./routes/boundaries.routes";
import { createBrowsersRoutes } from "./routes/browsers.routes";
import { createCapabilitiesRoutes } from "./routes/capabilities.routes";
import { createCheckInsRoutes } from "./routes/check-ins.routes";
import { createComponentsRoutes } from "./routes/components.routes";
import { createComputersActionsRoutes } from "./routes/computers-actions.routes";
import { createComputersControlRoutes } from "./routes/computers-control.routes";
import { createComputersFleetRoutes } from "./routes/computers-fleet.routes";
import { createComputersWorkspaceRoutes } from "./routes/computers-workspace.routes";
import { createConnectionsRoutes } from "./routes/connections.routes";
import { createConversationActionsRoutes } from "./routes/conversation-actions.routes";
import { createConversationsRoutes } from "./routes/conversations.routes";
import { createCredentialsRoutes } from "./routes/credentials.routes";
import { createDeliveriesRoutes } from "./routes/deliveries.routes";
import { createDeploymentRoutes } from "./routes/deployment.routes";
import { createGoalTriggersRoutes } from "./routes/goal-triggers.routes";
import { createGoalsRoutes } from "./routes/goals.routes";
import { createGroupsTransportRoutes } from "./routes/groups.routes";
import { createHostRecorderRoutes } from "./routes/host-recorder.routes";
import { createLearningGoneAdminRoutes } from "./routes/learning-gone-admin.routes";
import { createLearningGoneAdminExtraRoutes } from "./routes/learning-gone-admin-extra.routes";
import { createLearningGonePersonRoutes } from "./routes/learning-gone-person.routes";
import { createMeOrgsRoutes } from "./routes/me-orgs.routes";
import { createMemoryRoutes } from "./routes/memory.routes";
import { createModelsRoutes } from "./routes/models.routes";
import { createNetworkPoliciesRoutes } from "./routes/network-policies.routes";
import { createNotificationsRoutes } from "./routes/notifications.routes";
import { createOrgSettingsRoutes } from "./routes/org-settings.routes";
import { createOrganizationsRoutes } from "./routes/organizations.routes";
import { createPasswordsRoutes } from "./routes/passwords.routes";
import { createPeopleRoutes } from "./routes/people.routes";
import { createPeopleAccountRoutes } from "./routes/people-account.routes";
import { createPeoplePrefsRoutes } from "./routes/people-prefs.routes";
import { createRecorderPublicRoutes } from "./routes/recorder-public.routes";
import { createReviewerGuidanceRoutes } from "./routes/reviewer-guidance.routes";
import { createRoutinesRoutes } from "./routes/routines.routes";
import { createSharedConnectionsRoutes } from "./routes/shared-connections.routes";
import { createSkillsRoutes } from "./routes/skills.routes";
import { createTasksRoutes } from "./routes/tasks.routes";
import { createTeamBotsRoutes } from "./routes/team-bots.routes";
import { createTeamsRoutes } from "./routes/teams.routes";
import { createVoiceTelemetryRoutes } from "./routes/voice-telemetry.routes";

export type { TransportDeps } from "./deps";
export { DEFAULT_ORGANIZATION_ID, problem, resolveOrganization } from "./org";

/**
 * Instantiates every chained domain router once so runtime mounting and OpenAPI 3.1
 * derivation share a single source of truth with zero drift.
 */
export function buildV2RouterGroups(deps: TransportDeps) {
  const setupSources = deps.coworker?.setup;
  const setupPort = setupSources
    ? {
        read: async (role: string) => {
          const audience: "admin" | "member" =
            role === "admin" || setupSources.localEvaluation
              ? "admin"
              : "member";
          return {
            audience,
            rows: setupRows(await setupSources.facts(), {
              productName: setupSources.productName,
              audience,
              ...(setupSources.edition
                ? { edition: setupSources.edition }
                : {}),
            }),
          };
        },
        recheck: () => setupSources.recheck(),
      }
    : undefined;
  const botOps = deps.agentProfileStore
    ? createAgentOps({
        store: deps.agentProfileStore,
        isolationAvailable: deploymentCanIsolate(deps.config.computer),
        auditStore: deps.auditStore,
        sharedUse: deps.coworker?.shared?.use,
      })
    : null;
  const voiceService = createDirectVoiceService({
    voiceConfig: deps.config.voice,
    channels: deps.channelStore,
    profiles: deps.agentProfileStore,
    sessions: deps.voiceSessions,
  });

  const topLevel = [createMeOrgsRoutes(deps)] as const;
  const orgPublic = [
    createDeploymentRoutes({ ...deps, isSsoRequired: isSsoRequiredActive }),
    createRecorderPublicRoutes(deps),
  ] as const;
  const orgAuthed = [
    createPeopleRoutes(deps),
    createPeoplePrefsRoutes(deps),
    createPeopleAccountRoutes(deps),
    createOrganizationsRoutes(deps),
    createOrgSettingsRoutes({
      enterprise: {
        readOverview: async () => {
          const r = await readEnterpriseOverview();
          return r.ok ? { ok: true, data: { ...r.data } } : r;
        },
        updateSetting: updateEnterpriseSetting,
        stopInactiveComputers: stopEnterpriseInactiveComputers,
        readModelUsage: readEnterpriseModelUsage,
        readComputerActions: readEnterpriseComputerActions,
      },
      setup: setupPort,
    }),
    createBotsRoutes({ botOps }),
    createBotLifecycleTransportRoutes(deps),
    createConversationsRoutes(deps),
    createConversationActionsRoutes(deps),
    createGroupsTransportRoutes(deps),
    createAttachmentsRoutes(deps),
    createModelsRoutes(deps),
    createConnectionsRoutes(deps),
    createSharedConnectionsRoutes(deps),
    createSkillsRoutes(deps),
    createAppsRoutes(deps),
    createBotGrantsRoutes(deps),
    createAppAccessRoutes(deps),
    createMemoryRoutes(deps),
    createLearningGoneAdminRoutes(),
    createLearningGoneAdminExtraRoutes(),
    createLearningGonePersonRoutes(),
    createRoutinesRoutes(deps),
    createCheckInsRoutes(deps),
    createGoalsRoutes({
      ...deps,
      afterExposure: (actor, botId) =>
        afterExposureChange(deps.coworker?.shared?.use, actor, botId),
    }),
    createGoalTriggersRoutes(deps),
    createTasksRoutes(deps),
    createCapabilitiesRoutes({
      hasControls: hasEnterpriseControls,
      readOverview: readEnterpriseOverview,
      batchSetCapabilities,
      readCallerCapabilities,
      stopMemberComputers: stopEnterpriseMemberComputers,
    }),
    createNetworkPoliciesRoutes(),
    createBoundariesRoutes(deps),
    createApprovalsPersonRoutes(deps),
    createApprovalsPersonRulesRoutes(deps),
    createApprovalsOrgRoutes(deps),
    createComputersFleetRoutes(deps),
    createComputersControlRoutes(deps),
    createComputersActionsRoutes(deps),
    createComputersWorkspaceRoutes(deps),
    createBrowsersRoutes(deps),
    createComponentsRoutes(deps),
    createBotComponentsRoutes(deps),
    createHostRecorderRoutes(deps),
    createPasswordsRoutes(deps),
    createCredentialsRoutes({ ...deps, parseCredentialInput }),
    createDeliveriesRoutes(deps),
    createNotificationsRoutes(deps),
    createVoiceTelemetryRoutes({ voiceService }),
    createAuditIdpRoutes(deps),
    createReviewerGuidanceRoutes(deps),
    createTeamBotsRoutes(deps),
    createTeamsRoutes(),
  ] as const;
  return { topLevel, orgPublic, orgAuthed };
}

export function collectV2OpenApiMounts(
  deps: TransportDeps,
): OpenApiRouterMount[] {
  const { topLevel, orgPublic, orgAuthed } = buildV2RouterGroups(deps);
  return [
    ...topLevel.map((router) => ({ prefix: "/api/v2/people/me", router })),
    ...orgPublic.map((router) => ({
      prefix: "/api/v2/organizations/:organizationId",
      router,
    })),
    ...orgAuthed.map((router) => ({
      prefix: "/api/v2/organizations/:organizationId",
      router,
    })),
  ];
}

/**
 * Root `/api/v2` transport router built directly over Layer 2 domain services.
 * Zero `app.fetch` HTTP loopback relay proxies; all errors return RFC-9457 Problem Details.
 */
export function createV2TransportRouter(deps: TransportDeps) {
  const v2 = new Hono<OrgEnv>();
  const requireOrgUser = createOrgRequireUser(deps.requireUser);
  const { topLevel, orgPublic, orgAuthed } = buildV2RouterGroups(deps);

  const top = new Hono<OrgEnv>();
  top.use("*", requireOrgUser);
  for (const router of topLevel) top.route("/", router);
  v2.route("/people/me", top);

  const org = new Hono<OrgEnv>();
  org.use("*", resolveOrganization);
  for (const router of orgPublic) org.route("/", router);
  org.use("*", requireOrgUser);

  if (deps.channelEvents) {
    const events = deps.channelEvents;
    org.get(
      "/conversation-events",
      upgradeWebSocket((context) => {
        const { id: userId } = context.var.actor;
        let detach = () => {};
        return {
          onOpen: (_event, ws) => {
            detach = events.register(userId, (payload) => ws.send(payload));
          },
          onClose: () => detach(),
          onError: () => detach(),
        };
      }),
    );
  }

  for (const router of orgAuthed) org.route("/", router);

  org.all("*", (c) =>
    problem(c, 404, `Endpoint not found: ${c.req.method} ${c.req.path}`, {
      code: "not_found",
    }),
  );
  v2.route("/organizations/:organizationId", org);

  v2.notFound((c) =>
    problem(c, 404, `Endpoint not found: ${c.req.method} ${c.req.path}`, {
      code: "not_found",
    }),
  );
  v2.onError((err, c) => {
    console.error("[api/v2] unhandled error:", err);
    return problem(
      c,
      500,
      err instanceof Error ? err.message : "Internal server error.",
      { code: "internal_error" },
    );
  });

  return v2;
}
