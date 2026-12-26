import { botAvatarDesignSchema } from "@openbot/shared/bot-avatar-design";
import { z } from "zod";
import * as C from "./common";

const {
  s,
  sn,
  so,
  sno,
  b,
  bo,
  n,
  no,
  sa,
  rec,
  pageSchema: pg,
  wrapSchema: wr,
} = C;
const botVis = z.enum(["public", "private"]);
const aiLogin = z.enum(["plan", "api-key", "endpoint", "oauth"]);
const credKind = z.enum([
  "model",
  "connector",
  "agent",
  "mcp",
  "mcp_oauth_client",
  "mcp_user_token",
]);
const minClients = z.object({ web: so, desktop: so, mobile: so, recorder: so });

/** Core domain DTO schemas: Bots, Models, AI Connection, Deployment, Orgs, Credentials. */
export const botNotifySchema = C.notifyEnum;
export const botSchema = z.object({
  id: s,
  name: s,
  title: s,
  roleDescription: s,
  avatarSeed: s,
  avatarDesign: botAvatarDesignSchema.nullable().optional(),
  visibility: botVis,
  hidden: b,
  pinned: b,
  systemOwned: b,
  packageBotId: sno,
  endpoint: sn,
  hasAuth: b,
  hasCallbackToken: b,
  isolated: b,
  instructions: so,
  framework: so,
  voiceInstructions: so,
  voice: so,
  imageProvider: so,
  imageModel: so,
  canManage: b,
  mine: b,
  withheld: bo,
  assignedToMe: b,
  builtIn: b,
  runsOnOpenBotModel: b,
  keyFromOpenBot: b,
  isolationActive: b,
  isolationOffReason: z.enum(["admin", "deployment"]).nullable(),
});
export type BotDto = z.infer<typeof botSchema>;
export const createBotInputSchema = z.object({
  name: s.min(1).max(80),
  title: s.max(120),
  roleDescription: s.min(1).max(1000),
  visibility: botVis,
  isolated: bo,
  instructions: s.max(1000).optional(),
  avatarDesign: botAvatarDesignSchema.nullable().optional(),
  voiceInstructions: sno,
  voice: sno,
  imageProvider: sno,
  imageModel: sno,
});
export const updateBotAvatarInputSchema = z.object({
  avatarDesign: botAvatarDesignSchema.nullable(),
  onlyIfUnset: bo,
});
export const botResponseSchema = wr("bot", botSchema);
export const updateBotResponseSchema = z.object({
  bot: botSchema,
  sharedApps: C.sharedAppsAfterChangeSchema.optional(),
});
export type UpdateBotResponseDto = z.infer<typeof updateBotResponseSchema>;
export const botLifecycleSchema = z.object({
  botId: s,
  paused: b,
  pausedAt: sn,
  notify: C.notifyEnum,
});
export const botPauseResponseSchema = z.object({
  lifecycle: botLifecycleSchema,
  stoppedTurns: n,
});
export const botResetInputSchema = z.object({ validateOnly: b });
export const botResetResponseSchema = z.object({
  validateOnly: b,
  deleted: z.object({
    conversations: n,
    sharedConversationsKept: n,
    memorySources: n,
    memories: n,
    routines: n,
    responsibilities: n,
    followUps: n,
    formedMemories: n,
    backgroundResearch: n,
    standingApprovals: n,
  }),
});
export const botHandoffSchema = z.object({
  handoff: z.object({ enabled: b, canGrant: b, reachable: sa, grantable: b }),
});
export const stopBotHandoffInputSchema = z.object({ handoffId: s });
export const reportBotDeclineInputSchema = z.object({
  reason: s.min(1),
  request: so,
});
export const botActivitySchema = z.object({
  inProgress: z.array(rec),
  scheduled: z.array(rec),
  onDemand: z.array(rec),
  completed: z.array(rec),
});
export const botAttentionSchema = z.object({
  attention: z.array(rec),
  lastPingId: sn,
  nextCursor: sn,
});
export const modelCatalogueSchema = z.object({
  provider: s,
  source: z.enum([
    "openai",
    "anthropic",
    "google",
    "xai",
    "gateway",
    "chatgpt",
    "claude",
  ]),
  exposure: z.enum(["all", "allowed"]),
  default: s,
  models: z.array(
    z.object({
      id: s,
      label: s,
      provider: so,
      providerLabel: so,
      vendor: so,
      efforts: sa.optional(),
      defaultEffort: so,
    }),
  ),
  choosable: b,
  listed: b,
});
export type ModelCatalogueDto = z.infer<typeof modelCatalogueSchema>;
export const modelChoiceSchema = z.object({
  model: sn,
  effort: sn,
  unverified: z.object({ model: s, label: s }).optional(),
});
export type ModelChoiceDto = z.infer<typeof modelChoiceSchema>;
export const replaceModelChoiceInputSchema = z.object({
  model: sn,
  effort: sn,
});
export const aiConnectionProviderSchema = z.enum([
  "openai",
  "anthropic",
  "google",
  "xai",
  "unbiased",
  "openai-compatible",
]);
export const aiConnectionSchema = z.object({
  provider: aiConnectionProviderSchema.nullable(),
  login: aiLogin.nullable(),
  model: sn,
  endpointHost: sn,
  keySet: b,
  ready: b,
  source: z.enum(["stored", "environment", "none"]),
  editable: b,
  saved: z.array(
    z.object({
      provider: aiConnectionProviderSchema,
      login: aiLogin,
      endpointHost: sn,
    }),
  ),
  changedAt: sn,
});
export type AiConnectionDto = z.infer<typeof aiConnectionSchema>;
export const aiConnectionInputSchema = z.object({
  provider: aiConnectionProviderSchema,
  login: aiLogin,
  apiKey: so,
  useSavedKey: bo,
  baseUrl: so,
  model: so,
});
export const linkedAccountProviderSchema = z.object({
  id: z.enum(["slack", "github"]),
  title: s,
});
export const deploymentSchema = z.object({
  edition: z.enum(["team", "personal"]),
  localEvaluation: b,
  generativeUi: b,
  selfHostBanner: b,
  transcription: b,
  voice: b,
  durableHistory: b,
  authProviders: z.array(z.enum(["google", "microsoft", "okta"])),
  ssoConfigured: b,
  ssoRequired: b,
  builtInBots: b,
  isolatedBots: b,
  botComputers: b,
  attachmentLimits: z
    .object({ imageBytes: n, documentBytes: n, fileBytes: n })
    .optional(),
  api: sa.optional(),
  minimumClients: minClients.optional(),
  securityMinimumClients: minClients.optional(),
  launcherApi: no,
  extensionApi: no,
});
export const organizationSchema = z.object({
  id: s,
  slug: s,
  name: s,
  personal: b,
  role: s,
  active: b,
});
export const organizationsPageSchema = pg(
  "organizations",
  organizationSchema,
).extend({ canCreate: b });
export const createOrgInputSchema = z.object({ name: s.min(1) });
export const updateOrgInputSchema = z.object({ name: so });
export const orgMemberSchema = z.object({
  id: s,
  email: s,
  name: sn,
  image: sn,
  role: z.enum(["owner", "admin", "member"]),
  removable: b,
  assignableRoles: sa,
  joinedAt: s,
});
export const updateOrgMemberInputSchema = z.object({ role: s });
export const createInvitationInputSchema = z.object({
  email: s.email(),
  role: so,
});
export const orgSettingsSchema = z.object({
  ssoRequired: b,
  actionRecording: b,
  inactiveComputerDays: n,
  modelAllowlist: z.object({ enabled: b, models: sa }),
  mcpAllowlist: z.object({ enabled: b, servers: sa }),
  skillSharing: b,
  proactiveDailyRuns: n,
  modelSelection: b,
  context: z
    .object({
      builtInModel: sn,
      directoryGroups: sa,
      apps: z.array(z.object({ id: s, title: s, url: s })),
      defaultDestinations: sa,
      scim: z.object({
        configured: b,
        connectionId: s,
        baseUrl: sn,
        rotating: b,
      }),
      otel: z.object({ configured: b }),
      actionRecordRetentionDays: n,
      computerMode: z.enum(["per-person", "shared", "none"]).optional(),
    })
    .optional(),
});
export const updateOrgSettingsInputSchema = orgSettingsSchema.partial();
export const credentialSchema = z.object({
  id: s,
  kind: credKind,
  provider: s,
  keyId: s,
  metadata: rec,
  createdAt: s,
  revokedAt: sn,
});
export const createCredentialInputSchema = z.object({
  kind: credKind,
  provider: s.min(1),
  keyId: so,
  secret: s.min(1),
  metadata: rec.optional(),
});
export const modelKeyResSchema = z.object({
  provider: z.enum(["openai", "anthropic"]),
  keyId: s,
  set: b,
});
