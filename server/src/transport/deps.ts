import type { MiddlewareHandler } from "hono";
import type { ActionCardRouteDeps } from "../action-cards/routes";
import type { ResolvedBotAvatar } from "../agents/avatar-png";
import type { BotLifecycleServices } from "../agents/lifecycle-routes";
import type { AgentProfileStore } from "../agents/profile-store";
import type { RuleVocabulary } from "../approvals/rule-vocabulary";
import type { ApprovalService } from "../approvals/service";
import type { ArtifactEventHub, ArtifactStore } from "../artifacts";
import type { AuditReader, AuditStore } from "../audit";
import type { AppVariables, AuthService, RoleRepository } from "../auth/guards";
import type { IdentityProviderStore } from "../auth/identity-provider-store";
import type { BackgroundAgentRouteDeps } from "../background-agents";
import type { BotDockRouteDeps } from "../bot-dock";
import type { BotBrowserRouteDeps } from "../browser/bot-browser";
import type { BrowserRouteDeps } from "../browser/routes";
import type { AttachmentService } from "../channels/attachment-service";
import type { ChannelEventHub } from "../channels/events";
import type { GroupConversations } from "../channels/group";
import type { ModelChoices } from "../channels/model-choice";
import type { ChannelStore } from "../channels/routes";
import type { ThreadIdentity } from "../channels/thread-identity";
import type { ComponentStore } from "../components/store";
import type { ComputerGateway } from "../computer/gateway";
import type { PageFrameStore } from "../computer/page-frames";
import type { PolicyStore } from "../computer/policy-store";
import type { DeploymentConfig } from "../config";
import type { CredentialAdminService } from "../credentials";
import type { createDeliveryRoutes } from "../delivery/routes";
import type { HostAccessBroker } from "../host-access/broker";
import type { IdentityStore } from "../identity/store";
import type { MemoryIngestion } from "../memory/ingestion";
import type { MemoryStore } from "../memory/store";
import type { ModelCatalogueReader } from "../model-catalogue";
import type { SignInService } from "../passwords/service";
import type { OnboardingStore } from "../people/onboarding";
import type { ProfileStore } from "../people/profile";
import type { PeopleStore } from "../people/store";
import type { BrokerProvider } from "../plugins/access";
import type { AccountModeSwitch } from "../plugins/account-mode";
import type { ComposioBroker } from "../plugins/broker";
import type { SharedUseStore } from "../plugins/shared-use-store";
import type { PluginStore } from "../plugins/store";
import type { ProactiveEngine } from "../proactive/engine";
import type { ProactiveStore } from "../proactive/store";
import type { RecorderExtensionDeps } from "../recorder/wiring";
import type { ResponsibilityBindingStore } from "../responsibilities/bindings";
import type { ResponsibilityEngine } from "../responsibilities/engine";
import type { TriggerStore } from "../responsibilities/triggers";
import type { ResponsibilityStore } from "../responsibilities/types";
import type { RoutineStore } from "../routines/routes";
import type { RoutineRunner } from "../routines/runner";
import type { IntentRouter } from "../routing/classify";
import type { ModelCompleter } from "../routing/model";
import type { SetupSources } from "../setup/checklist";
import type { TaskRunner } from "../tasks/runner";
import type { TaskStore } from "../tasks/store";
import type { TeamBots } from "../team-bots/team-bots";
import type { UserInstructionsStore } from "../user-instructions";
import type { UserPreferencesStore } from "../user-preferences";
import type { VoiceSessionServices } from "../voice/session-routes";

/**
 * Layer 3 Transport Dependencies — ZERO `db/` or `drizzle-orm` imports.
 * All `/api/v2` chained domain routers call these Layer 2 services directly in-process.
 */
export interface TransportCoworkerDeps {
  readonly approvals?: ApprovalService;
  readonly recorder?: RecorderExtensionDeps;
  readonly browser?: Omit<BrowserRouteDeps, "requireUser" | "auditStore">;
  readonly botBrowser?: Omit<
    BotBrowserRouteDeps,
    "gateway" | "auditStore" | "botName"
  >;
  readonly shared?: {
    readonly modes: AccountModeSwitch;
    readonly use: SharedUseStore;
  };
  readonly passwords?: SignInService;
  readonly delivery?: {
    readonly authenticated: Omit<
      Parameters<typeof createDeliveryRoutes>[0],
      "requireUser"
    >;
    readonly hasSlackIdentity?: boolean;
  };
  readonly memory?: {
    readonly store: MemoryStore;
    readonly ingestion: MemoryIngestion;
  };
  readonly proactive?: {
    readonly store: ProactiveStore;
    readonly engine: ProactiveEngine;
  };
  readonly tasks?: { readonly store: TaskStore; readonly runner: TaskRunner };
  readonly responsibilities?: {
    readonly store: ResponsibilityStore;
    readonly engine: ResponsibilityEngine;
    readonly bindings: ResponsibilityBindingStore;
    readonly triggers?: {
      readonly store: TriggerStore;
      readonly emailDomain: string | null;
    };
  };
  readonly groups?: GroupConversations;
  readonly teamBots?: TeamBots;
  readonly lifecycle?: BotLifecycleServices;
  readonly setup?: SetupSources;
  readonly models?: ModelCatalogueReader;
  readonly modelChoices?: ModelChoices;
  readonly boundaryWriter?: ModelCompleter;
  readonly approvalRules?: {
    readonly vocabulary: () => Promise<RuleVocabulary>;
  };
  readonly artifacts?: {
    readonly store: ArtifactStore;
    readonly events: ArtifactEventHub;
  };
  readonly actionCards?: Omit<ActionCardRouteDeps, "requireUser">;
  readonly botAvatar?: {
    readonly resolveAvatar: (
      botId: string,
    ) => Promise<ResolvedBotAvatar | null>;
    readonly resolveAvatarSeed?: (botId: string) => Promise<string | null>;
  };
  readonly botDock?: Omit<BotDockRouteDeps, "requireUser">;
  readonly backgroundAgents?: Omit<
    BackgroundAgentRouteDeps,
    "requireUser" | "enabled"
  >;
}

export interface TransportDeps {
  readonly config: DeploymentConfig;
  readonly requireUser: MiddlewareHandler<{ Variables: AppVariables }>;
  readonly auth?: AuthService;
  readonly roleRepository?: RoleRepository;
  readonly auditReader?: AuditReader;
  readonly auditStore?: AuditStore;
  readonly credentialService?: CredentialAdminService;
  readonly computerGateway?: ComputerGateway;
  readonly computerPolicy?: PolicyStore;
  readonly agentProfileStore?: AgentProfileStore;
  readonly channelStore?: ChannelStore;
  readonly channelEvents?: ChannelEventHub;
  readonly componentStore?: ComponentStore;
  readonly pluginStore?: PluginStore;
  readonly threadIdentity?: ThreadIdentity;
  readonly peopleStore?: PeopleStore;
  readonly identityProviders?: IdentityProviderStore;
  readonly intentRouter?: IntentRouter;
  readonly pageFrames?: PageFrameStore;
  readonly routineRunner?: RoutineRunner;
  readonly routineStore?: RoutineStore;
  readonly onboardingStore?: OnboardingStore;
  readonly userInstructions?: UserInstructionsStore;
  readonly attachments?: AttachmentService;
  readonly hostAccessBroker?: HostAccessBroker;
  readonly desktopHostToken?: string;
  readonly composio?: {
    readonly broker: ComposioBroker;
    readonly provider: BrokerProvider;
  };
  readonly userPreferences?: UserPreferencesStore;
  readonly voiceSessions?: VoiceSessionServices;
  readonly identity?: IdentityStore;
  readonly hasGithubIdentityCallback?: boolean;
  readonly profileStore?: ProfileStore;
  readonly hasLegacySandboxedStore?: boolean;
  readonly coworker?: TransportCoworkerDeps;
}
