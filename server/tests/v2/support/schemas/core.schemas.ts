import { z } from "zod";

/**
 * Canonical Zod 4 wire schemas for Core domains:
 * Deployment, Organizations, People, Bots, Lifecycle, Conversations, Groups, Models & Connections.
 */

export const problemDetailsSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string(),
  code: z.string().optional(),
});

export const personRoleSchema = z.enum(["admin", "member"]);

export const organizationSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  personal: z.boolean(),
  role: personRoleSchema,
  active: z.boolean(),
});

export const listOrganizationsResponseSchema = z.object({
  organizations: z.array(organizationSchema),
  canCreate: z.boolean(),
  nextCursor: z.string().nullable(),
});

export const deploymentResponseSchema = z.object({
  edition: z.string(),
  localEvaluation: z.boolean(),
  generativeUi: z.boolean(),
  selfHostBanner: z.boolean(),
  transcription: z.boolean(),
  voice: z.boolean(),
  durableHistory: z.boolean(),
  authProviders: z.array(z.string()),
  ssoConfigured: z.boolean(),
  ssoRequired: z.boolean(),
  builtInBots: z.boolean(),
  isolatedBots: z.boolean(),
  botComputers: z.boolean(),
  attachmentLimits: z.record(z.string(), z.unknown()),
  api: z.array(z.string()),
});

export const personSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  image: z.string().nullable(),
  role: personRoleSchema,
  needsName: z.boolean(),
  onboarding: z.unknown(),
  providers: z.array(z.string()),
  lastSignedInAt: z.string().nullable(),
  revoked: z.boolean(),
  configuredAdmin: z.boolean(),
});

export const getPersonResponseSchema = z.object({
  person: personSchema,
  openbotVersion: z.string().nullable(),
});

export const listPeopleResponseSchema = z.object({
  people: z.array(personSchema),
  nextCursor: z.string().nullable(),
});

export const organizationMemberSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  image: z.string().nullable(),
  role: personRoleSchema,
  removable: z.boolean(),
  assignableRoles: z.array(personRoleSchema),
  joinedAt: z.string(),
});

export const listMembersResponseSchema = z.object({
  members: z.array(organizationMemberSchema),
  nextCursor: z.string().nullable(),
});

export const organizationSettingsSchema = z.object({
  ssoRequired: z.boolean(),
  actionRecording: z.boolean(),
  inactiveComputerDays: z.number(),
  modelAllowlist: z.unknown(),
  mcpAllowlist: z.unknown(),
  skillSharing: z.boolean(),
  proactiveDailyRuns: z.number(),
  modelSelection: z.boolean(),
  context: z.object({
    builtInModel: z.string().nullable(),
    directoryGroups: z.array(z.string()),
    apps: z.array(
      z.object({ id: z.string(), title: z.string(), url: z.string() }),
    ),
    defaultDestinations: z.array(z.string()),
    scim: z.object({
      configured: z.boolean(),
      connectionId: z.string(),
      baseUrl: z.string().nullable(),
      rotating: z.boolean(),
    }),
    otel: z.object({ configured: z.boolean() }),
    actionRecordRetentionDays: z.number(),
  }),
});

export const botSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    title: z.string(),
    roleDescription: z.string(),
    visibility: z.enum(["public", "private"]),
  })
  .passthrough();

export const listBotsResponseSchema = z.object({
  bots: z.array(botSchema),
  nextCursor: z.string().nullable(),
});

export const botResponseSchema = z.object({
  bot: botSchema,
  sharedApps: z.unknown().optional(),
});

export const botLifecycleSchema = z.object({
  botId: z.string(),
  paused: z.boolean(),
  pausedAt: z.string().nullable(),
  notify: z.string(),
});

export const conversationSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    botIds: z.array(z.string()),
    threadId: z.string(),
    active: z.boolean(),
    lastMessageAt: z.string().nullable(),
  })
  .passthrough();

export const listConversationsResponseSchema = z.object({
  conversations: z.array(conversationSchema),
  nextCursor: z.string().nullable(),
});

export const conversationResponseSchema = z.object({
  conversation: conversationSchema,
});

export const routeConversationResponseSchema = z
  .object({
    botId: z.string(),
    name: z.string(),
    reason: z.string(),
    fallback: z.boolean(),
    viaMention: z.boolean(),
    undecided: z.string().nullable().optional(),
  })
  .passthrough();

export const modelCatalogueResponseSchema = z
  .object({
    choosable: z.boolean(),
    listed: z.boolean(),
  })
  .passthrough();

export const aiConnectionSchema = z.object({
  provider: z.string().nullable(),
  login: z.string().nullable(),
  model: z.string().nullable(),
  endpointHost: z.string().nullable(),
  keySet: z.boolean(),
  ready: z.boolean(),
  source: z.string(),
  editable: z.boolean(),
  saved: z.array(z.unknown()),
  changedAt: z.string().nullable(),
});

export const connectionCheckSchema = z
  .object({
    verified: z.boolean(),
    verifiedAt: z.string().nullable(),
    checkedAction: z.unknown().nullable(),
    checkable: z.boolean(),
  })
  .nullable();

export const personConnectionSchema = z.object({
  appId: z.string(),
  connectedAt: z.string(),
  revoked: z.boolean(),
  scope: z.string().nullable(),
  accountLabel: z.string().nullable(),
  canDisconnect: z.boolean(),
  check: connectionCheckSchema,
  canAddAccount: z.boolean(),
});

export const sharedConnectionSchema = z.object({
  appId: z.string(),
  connected: z.boolean(),
  connectedAt: z.string().nullable(),
  connectedBy: z.string().nullable(),
  accountName: z.string().nullable(),
  check: connectionCheckSchema,
});
