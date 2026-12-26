import * as O from "../org";
import * as S from "../schemas";

const route = O.tagOp("Credentials");

type CredKind =
  | "model"
  | "agent"
  | "connector"
  | "mcp"
  | "mcp_oauth_client"
  | "mcp_user_token";

type CredRow = {
  id: string;
  kind: string;
  provider: string;
  keyId: string;
  metadata?: Record<string, unknown>;
  createdAt?: Date | string | null;
  revokedAt?: Date | string | null;
};
const mapCred = (r: CredRow) => ({
  id: r.id,
  kind: r.kind as CredKind,
  provider: r.provider,
  keyId: r.keyId,
  metadata: r.metadata ?? {},
  createdAt: O.toIsoString(r.createdAt) ?? O.EPOCH_ISO,
  revokedAt: O.toIsoString(r.revokedAt),
});

type CredCreateInput = {
  kind: CredKind;
  provider: string;
  keyId: string;
  metadata: Record<string, unknown>;
  plaintext: string;
  actorUserId?: string;
};

export interface CredentialsRouteDeps {
  credentialService?: {
    readonly modelKey?: { provider: string; keyId: string };
    list(): Promise<readonly CredRow[]>;
    create(input: CredCreateInput): Promise<CredRow>;
    revoke(
      id: string,
      actorUserId: string,
    ): Promise<{ id: string; revokedAt: Date | string | null }>;
  };
  parseCredentialInput: (
    value: unknown,
    actorUserId: string,
    options: {
      secretField: "plaintext" | "secret";
      defaultMetadata?: boolean;
      modelKey?: { provider: string; keyId: string };
    },
  ) => CredCreateInput | null;
  coworker?: { models?: { refresh(): unknown } };
}

/** Org-scoped Admin Credentials Vault & Model Key routes (4 chained routes). */
export function createCredentialsRoutes(deps: CredentialsRouteDeps) {
  const { credentialService: svc } = deps;
  const models = deps.coworker?.models;
  const vaultAdmin = O.adminOnly("Only an admin can manage the vault.");
  const noVault = (c: O.OrgContext) =>
    O.problem(c, 503, "Credential storage is not configured.");

  return O.orgFactory
    .createApp()
    .get(
      "/credentials",
      route.list("listCredentials", "credentials", S.credentialSchema),
      vaultAdmin,
      async (c) => {
        if (!svc) return noVault(c);
        return O.page(c, "credentials", (await svc.list()).map(mapCred));
      },
    )
    .post(
      "/credentials",
      route(
        "createCredential",
        201,
        S.createCredentialInputSchema,
        S.credentialSchema,
      ),
      vaultAdmin,
      async (c) => {
        if (!svc) return noVault(c);
        const input = deps.parseCredentialInput(
          await O.readJsonObject(c),
          c.var.actor.id,
          {
            secretField: "secret",
            defaultMetadata: true,
            modelKey: svc.modelKey,
          },
        );
        if (!input) return O.badRequest(c, "Credential input is invalid.");
        const created = await svc.create(input);
        if (input.kind === "model") void models?.refresh();
        return c.json(mapCred(created), 201);
      },
    )
    .post(
      "/credentials/:credentialId/revoke",
      route("revokeCredential", S.credentialSchema),
      vaultAdmin,
      async (c) => {
        if (!svc) return noVault(c);
        try {
          const revoked = await svc.revoke(
            c.req.param("credentialId"),
            c.var.actor.id,
          );
          void models?.refresh();
          const row = (await svc.list()).find(
            (x: CredRow) => x.id === revoked.id,
          );
          return c.json(
            mapCred({
              ...(row ?? {
                id: revoked.id,
                kind: "model",
                provider: "",
                keyId: "",
              }),
              revokedAt: O.toIsoString(revoked.revokedAt),
            }),
            200,
          );
        } catch (error) {
          const status = O.namedErrorStatus(error, "CredentialRefusedError");
          if (status !== null && error instanceof Error)
            return O.problem(c, status, error.message);
          throw error;
        }
      },
    )
    .get(
      "/model-key",
      route("getModelKey", S.modelKeyResSchema),
      vaultAdmin,
      async (c) => {
        if (!svc) return noVault(c);
        if (!svc.modelKey)
          return O.notAvailable(
            c,
            "This Supabots' Bots do not read a model key from the vault.",
            "model_key_not_configured",
            404,
          );
        const { provider: rawProvider, keyId } = svc.modelKey;
        const provider: "openai" | "anthropic" =
          rawProvider === "anthropic" ? "anthropic" : "openai";
        const set = (await svc.list()).some(
          (r) =>
            r.kind === "model" &&
            r.keyId === keyId &&
            r.provider === rawProvider &&
            !r.revokedAt,
        );
        return c.json({ provider, keyId, set }, 200);
      },
    );
}

export type CredentialsRoutes = ReturnType<typeof createCredentialsRoutes>;
