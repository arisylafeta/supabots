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
const optBoolMap = z.record(s, b.nullable()).optional();

/** Platform DTO schemas: Capabilities, Approvals, People, Teams, Apps, Skills, Computers. */
export const capabilitySchema = z.object({
  id: s,
  title: s,
  description: s,
  default: b,
  organization: b.nullable(),
  roles: z.record(s, b),
  groups: z.record(s, b),
  teams: z.record(s, b).optional(),
});
export const updateCapabilityInputSchema = z.object({
  organization: b.nullable().optional(),
  roles: optBoolMap,
  groups: optBoolMap,
  teams: optBoolMap,
});
export const batchCapabilitiesInputSchema = z.object({
  changes: z.array(
    z.object({
      scopeKind: z.enum(["organization", "role", "group", "team"]),
      scopeId: so,
      capability: s,
      allowed: b.nullable(),
    }),
  ),
  authoring: z.object({ source: z.literal("english"), text: s }).optional(),
});
export const callerCapabilitiesSchema = z.object({
  capabilities: z.record(s, b),
  enforced: b,
});
export const approvalRuleSchema = z.object({
  id: s,
  botId: s,
  toolRef: s,
  effect: s,
  scope: s,
  behaviour: C.ruleBehaviourSchema,
  createdBy: sno,
  account: sno,
  kind: sno,
  createdAt: s,
});
export const approvalSettingsSchema = z.object({
  enforceAutoReview: b,
  customRulesEnabled: b,
  hostCommandsCap: C.hostCmdPolicySchema,
  actionKinds: z.partialRecord(
    C.actionKindSchema,
    z.enum(["open", "ask", "hand_off"]),
  ),
});
export const approvalPreferencesSchema = z.object({
  enabled: b,
  autoReview: b,
  hostCommands: C.hostCmdPolicySchema,
  effectiveHostCommands: C.hostCmdPolicySchema,
});
export const personSchema = z.object({
  id: s,
  email: s,
  name: sn,
  image: sn,
  role: C.roleEnum,
  needsName: b,
  onboarding: z.object({ step: n, completedAt: sn }).nullable(),
  providers: sa,
  lastSignedInAt: sn,
  revoked: b,
  configuredAdmin: b,
});
export const personResponseSchema = wr("person", personSchema);
export const getPersonResSchema = z.object({
  person: personSchema,
  openbotVersion: sn,
});
export const updatePersonInputSchema = z.object({ name: so, role: so });
export const teamSchema = z.object({
  id: s,
  name: s,
  description: sn,
  parentTeamId: sn,
  source: z.enum(["openbot", "directory"]),
  memberCount: n,
  role: z.enum(["maintainer", "member"]).nullable(),
  canManage: b,
  canMove: b,
  canDelete: b,
  createdAt: s,
});
export const teamsPageSchema = pg("teams", teamSchema).extend({ canCreate: b });
export const createTeamInputSchema = z.object({ name: s.min(1) });
export const reviewerGuidanceSchema = z.object({ guidance: sn });
export const reviewerGuidanceTextInputSchema = z.object({ text: s.min(1) });
export const reviewerCheckResSchema = z.object({
  summary: sn,
  explanation: s,
  check: rec,
});
export const reviewerReplayReqSchema = z.object({ text: s, limit: no });
export const reviewerReplaySampleSchema = z.object({
  calls: n,
  skippedSafety: n,
});
export const networkPolicySchema = z.object({
  id: s,
  scopeKind: s,
  scopeId: s,
  mode: s,
  rules: z.array(z.unknown()),
  locked: b,
  updatedBy: sn,
  updatedAt: s,
});
export const auditEventSchema = z.object({
  id: s,
  actorUserId: sn,
  initiatorKind: s,
  initiatorId: sn,
  eventType: s,
  targetType: s,
  targetId: sn,
  payload: rec,
  createdAt: s,
});
export const identityProviderSchema = z.object({
  id: s,
  issuer: s,
  domain: s,
  protocol: C.idpProtoEnum,
  registeredBy: sn,
});
export const createIdentityProviderInputSchema = z.object({
  id: s.min(1),
  protocol: C.idpProtoEnum,
  domain: s.min(1),
  issuer: s.min(1),
  entryPoint: so,
  metadata: so,
  clientId: so,
  clientSecret: so,
});
export const skillSchema = z.object({
  slug: s,
  title: s,
  summary: s,
  instructions: s,
  tools: sa,
  ownerId: sn,
  botIds: sa,
  usableOnYourBots: b,
});
export const replaceSkillInputSchema = z.object({
  title: s.min(1),
  summary: so,
  instructions: s.min(1),
  tools: sa,
  forEveryone: bo,
});
export const appSummarySchema = z.object({
  id: s,
  title: s,
  source: z.enum(["catalogue", "address", "directory"]),
  directoryEntryId: sn,
  address: sn,
  logo: sn,
  vendor: sn,
  summary: s,
  docsUrl: s,
  hasCredential: b,
});
export const createAppInputSchema = z.union([
  z.object({
    from: z.literal("address"),
    title: s.min(1),
    url: s.url(),
    token: so,
  }),
  z.object({
    from: z.literal("directory"),
    directoryEntryId: s.min(1),
    instanceHost: so,
    credentialId: so,
  }),
]);
export const computersPageSchema = pg(
  "computers",
  z.object({
    id: s,
    computer: s,
    kind: z.enum(["person", "bot"]),
    personId: so,
    person: z.object({ name: sn, email: s }).optional(),
    botId: so,
    running: b,
    startedAt: sn,
    egress: sno,
    updateAvailable: bo,
  }),
).extend({ isolation: z.enum(["per-person", "shared"]) });
export const clientErrorInputSchema = z.object({
  source: z.enum(["error_boundary", "window_error", "unhandled_rejection"]),
  type: s,
  message: s,
  stack: so,
  surface: z.enum(["web", "desktop", "mobile"]),
  appVersion: so,
});
