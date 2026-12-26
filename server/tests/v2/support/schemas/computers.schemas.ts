import { z } from "zod";

/** Canonical Zod 4 wire schemas for Computers, Browsers, Components, Host Access, Recorder, Passwords & Credentials. */

export const ListComputersResponse = z.object({
  computers: z.array(z.unknown()),
  isolation: z.string(),
  nextCursor: z.string().nullable(),
});

export const GetPersonBrowserResponse = z
  .object({
    open: z.boolean(),
    tabs: z.array(z.unknown()),
    available: z.boolean(),
    computerId: z.string(),
  })
  .passthrough();

export const componentSchema = z.object({
  name: z.string(),
  title: z.string(),
  kind: z.string(),
  published: z.boolean(),
  publishedAt: z.string().nullable(),
  description: z.string().nullable(),
  source: z.unknown().nullable(),
  draft: z.unknown().nullable(),
  hasUnpublishedChanges: z.boolean().nullable(),
  withheldFrom: z.array(z.string()).nullable(),
  functions: z.array(z.string()).nullable(),
  updatedBy: z.string().nullable(),
  updatedAt: z.string(),
});

export const ListComponentsResponse = z.object({
  components: z.array(componentSchema),
  nextCursor: z.string().nullable(),
});

export const GetComponentResponse = componentSchema;

export const ListComponentFunctionsResponse = z.object({
  functions: z.array(
    z.object({
      name: z.string(),
      description: z.string(),
      reads: z.string(),
      granted: z.boolean(),
    }),
  ),
  nextCursor: z.string().nullable(),
});

export const ListBotComponentsResponse = z.object({
  components: z.array(z.unknown()),
  nextCursor: z.string().nullable(),
});

export const CheckBotComponentResponse = z.object({
  allowed: z.boolean(),
  reason: z.string().nullable(),
});

export const GetHostAccessResponse = z.object({
  connected: z.boolean(),
  desktop: z.boolean(),
  grants: z.array(z.unknown()),
  pending: z.array(z.unknown()),
});

export const ListRecorderConnectionsResponse = z.object({
  recorderConnections: z.array(z.unknown()),
  extensionIds: z.array(z.string()),
  nextCursor: z.string().nullable(),
});

export const ListRecordingsResponse = z.object({
  recordings: z.array(z.unknown()),
  unavailable: z.string().optional(),
  nextCursor: z.string().nullable(),
});

export const ListSavedLoginsResponse = z.object({
  savedLogins: z.array(z.unknown()),
  passwordManager: z.boolean(),
  nextCursor: z.string().nullable(),
});

export const ListSignInRequestsResponse = z.object({
  signInRequests: z.array(z.unknown()),
  nextCursor: z.string().nullable(),
});

export const GetSignInRequestResponse = z.object({
  signInRequest: z.unknown(),
});

export const credentialSchema = z.object({
  id: z.string(),
  kind: z.string(),
  provider: z.string(),
  keyId: z.string(),
  metadata: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
  revokedAt: z.string().nullable(),
});

export const ListCredentialsResponse = z.object({
  credentials: z.array(credentialSchema),
  nextCursor: z.string().nullable(),
});

export const CreateCredentialResponse = credentialSchema;
export const RevokeCredentialResponse = credentialSchema;

export const GetModelKeyResponse = z.object({
  provider: z.string(),
  keyId: z.string(),
  set: z.boolean(),
});
