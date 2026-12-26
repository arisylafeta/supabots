import { z } from "zod";

/** Canonical Zod 4 wire schemas for Skills, Apps, Bot Grants, App Access Requests & Shared Use. */

export const skillSchema = z.object({
  slug: z.string(),
  title: z.string(),
  summary: z.string(),
  instructions: z.string(),
  tools: z.array(z.string()),
  ownerId: z.string().nullable(),
  botIds: z.array(z.string()),
  usableOnYourBots: z.boolean(),
});

export const ListSkillsResponse = z.object({
  skills: z.array(skillSchema),
  nextCursor: z.string().nullable(),
});

export const GetSkillResponse = skillSchema;
export const ReplaceSkillResponse = skillSchema;

export const GetSkillTeamGrantsResponse = z.object({
  teams: z.array(z.string()),
});

export const appToolSchema = z.object({
  name: z.string(),
  ref: z.string(),
  description: z.string(),
  effect: z.enum(["read", "write"]),
  destructive: z.boolean(),
  grantedTo: z.array(z.string()),
  ownerGrantedTo: z.array(z.string()),
});

export const appSchema = z.object({
  id: z.string(),
  title: z.string(),
  source: z.enum(["catalogue", "address", "directory"]),
  directoryEntryId: z.string().nullable(),
  address: z.string().nullable(),
  logo: z.string().nullable(),
  vendor: z.string().nullable(),
  summary: z.string(),
  docsUrl: z.string(),
  connectsWith: z.enum(["nothing", "sign-in", "key", "unreadable"]).nullable(),
  hasCredential: z.boolean(),
  dynamicClient: z.boolean(),
  signIn: z.boolean(),
  entraScope: z.string().nullable(),
  accountMode: z.enum(["personal", "shared"]).nullable(),
  sharedAccountConnected: z.boolean(),
  sharedOnly: z.boolean(),
  ownerGrants: z.enum(["any", "admin"]),
  ownerGrantsChosen: z.enum(["any", "admin"]).nullable(),
  addedBy: z.string().nullable(),
  toolsRefreshedAt: z.string().nullable(),
  lastError: z.string().nullable(),
  skippedTools: z.array(z.string()),
  tools: z.array(appToolSchema),
  withdrawn: z.array(
    z.object({
      ref: z.string(),
      name: z.string(),
      grantedTo: z.array(z.string()),
    }),
  ),
});

export const ListAppsResponse = z.object({
  apps: z.array(appSchema),
  nextCursor: z.string().nullable(),
});

export const GetAppResponse = appSchema;
export const CreateAppResponse = appSchema;

export const appDirectoryEntrySchema = z.discriminatedUnion("source", [
  z.object({
    id: z.string(),
    source: z.literal("catalogue"),
    title: z.string(),
    summary: z.string(),
    appId: z.string().nullable(),
    vendor: z.string(),
    docsUrl: z.string(),
    auth: z.enum(["none", "deployment-bearer", "user-oauth", "builtin"]),
    perInstance: z.boolean(),
    oneStep: z.boolean(),
  }),
  z.object({
    id: z.string(),
    source: z.literal("directory"),
    title: z.string(),
    summary: z.string(),
    appId: z.string().nullable(),
    logo: z.string().nullable(),
    categories: z.array(z.string()),
    actionCount: z.number(),
    classifiedCount: z.number().nullable(),
    permissionCount: z.number().nullable(),
    scopedActionCount: z.number().nullable(),
    connectsWith: z.enum(["nothing", "sign-in", "key"]),
  }),
]);

export const ListAppDirectoryResponse = z.object({
  entries: z.array(appDirectoryEntrySchema),
  nextCursor: z.string().nullable(),
});

export const GetAppSetupResponse = z.object({
  directoryAvailable: z.boolean(),
  directoryProvider: z.enum(["composio", "arcade"]).nullable(),
  redirectUri: z.string().nullable(),
  authorizesPerAction: z.boolean(),
  botsMayCallBack: z.boolean(),
});

export const ListGiveableAppsResponse = z.object({
  apps: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      logo: z.string().nullable(),
      account: z.enum(["personal", "shared", "deployment"]),
    }),
  ),
  nextCursor: z.string().nullable(),
});

export const botGrantSchema = z.object({
  id: z.string(),
  kind: z.enum(["action", "skill", "bot"]),
  ref: z.string(),
  action: z
    .object({
      appId: z.string(),
      name: z.string(),
      description: z.string(),
      destructive: z.boolean(),
      read: z.boolean(),
    })
    .nullable(),
  skill: z
    .object({
      slug: z.string(),
      title: z.string(),
      summary: z.string(),
    })
    .nullable(),
});

export const ListBotGrantsResponse = z.object({
  grants: z.array(botGrantSchema),
  nextCursor: z.string().nullable(),
});

export const ReplaceBotGrantResponse = botGrantSchema;

export const botAppSchema = z.object({
  id: z.string(),
  title: z.string(),
  logo: z.string().nullable(),
  source: z.enum(["catalogue", "address", "directory"]),
  account: z.enum(["personal", "shared", "deployment"]),
  connect: z.enum(["oauth", "consent", "key"]).nullable(),
  state: z.string(),
  unavailable: z.string().nullable(),
  accountHolder: z.enum(["you", "owner"]).nullable(),
  asksFirst: z.boolean(),
  granted: z.boolean(),
  ownerGrants: z.enum(["any", "admin"]),
  givenByOwner: z.boolean(),
  needsConnect: z.boolean(),
  connectedAt: z.string().nullable(),
  requestKind: z.enum(["enable", "grant", "connect_shared"]).nullable(),
  pendingRequest: z
    .object({ id: z.string(), kind: z.string(), createdAt: z.string() })
    .nullable(),
});

export const ListBotAppsResponse = z.object({
  apps: z.array(botAppSchema),
  nextCursor: z.string().nullable(),
});

export const GetBotAppResponse = botAppSchema;

export const appAccessRequestSchema = z.object({
  id: z.string(),
  appId: z.string(),
  appTitle: z.string(),
  kind: z.enum(["enable", "grant", "connect_shared"]),
  status: z.string(),
  botId: z.string().nullable(),
  botName: z.string().nullable(),
  requestedBy: z.string(),
  requesterEmail: z.string().nullable(),
  requesterName: z.string().nullable(),
  createdAt: z.string(),
  resolvedAt: z.string().nullable(),
  resolvedBy: z.string().nullable(),
});

export const ListAppAccessRequestsResponse = z.object({
  appAccessRequests: z.array(appAccessRequestSchema),
  nextCursor: z.string().nullable(),
});

export const ListSharedUseRequestsResponse = z.object({
  sharedUseRequests: z.array(z.unknown()),
  nextCursor: z.string().nullable(),
});

export const GetBotSharedUseResponse = z.object({
  apps: z.array(z.unknown()),
  pending: z.array(z.unknown()),
});
