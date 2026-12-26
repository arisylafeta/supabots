import { z } from "zod";

/** Canonical Zod 4 wire schemas for Audit, Identity Providers, Reviewer Guidance, Team Bots, Teams & What-If. */

export const ListAuditEventsResponse = z.object({
  auditEvents: z.array(z.unknown()),
  nextCursor: z.string().nullable(),
});

export const GetAuditEventVocabularyResponse = z
  .object({
    bots: z.array(z.unknown()),
    people: z.array(z.unknown()),
    apps: z.array(z.unknown()),
    tools: z.array(z.unknown()),
    rules: z.array(z.unknown()),
  })
  .passthrough();

export const identityProviderSchema = z.object({
  id: z.string(),
  issuer: z.string(),
  domain: z.string(),
  protocol: z.enum(["saml", "oidc"]),
  registeredBy: z.string().nullable(),
});

export const ListIdentityProvidersResponse = z.object({
  identityProviders: z.array(identityProviderSchema),
  nextCursor: z.string().nullable(),
});

export const CreateIdentityProviderResponse = z.object({
  identityProvider: identityProviderSchema,
});

export const GetReviewerGuidanceResponse = z.object({
  guidance: z.string().nullable(),
});

export const GetReviewerGuidanceReplaySampleResponse = z.object({
  calls: z.number(),
  skippedSafety: z.number(),
});

export const teamBotSchema = z.object({
  botId: z.string(),
  name: z.string(),
  title: z.string(),
  roleDescription: z.string(),
  mine: z.boolean(),
  audience: z.enum(["team", "people"]),
  publishedAt: z.string(),
  assigned: z.boolean(),
  visibleToTeam: z.boolean(),
  people: z.array(z.string()).optional(),
  groups: z.array(z.string()).optional(),
  assignedGroups: z.array(z.string()).optional(),
});

export const ListTeamBotsResponse = z.object({
  teamBots: z.array(teamBotSchema),
  nextCursor: z.string().nullable(),
});

export const GetTeamBotResponse = z.object({ teamBot: teamBotSchema });

export const PublishTeamBotResponse = z.object({
  teamBot: teamBotSchema,
  sharedApps: z.unknown(),
});

export const AssignTeamBotResponse = z.object({
  teamBot: teamBotSchema,
  sharedApps: z.unknown(),
});

export const ListTeamsResponse = z.object({
  teams: z.array(z.unknown()),
  canCreate: z.boolean(),
  nextCursor: z.string().nullable(),
});

export const GetWhatIfVocabularyResponse = z.object({
  bots: z.array(z.unknown()),
  people: z.array(z.unknown()),
  groups: z.array(z.unknown()),
  teams: z.array(z.unknown()),
  apps: z.array(z.unknown()),
});
