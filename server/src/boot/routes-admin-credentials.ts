import { type Context, Hono, type MiddlewareHandler } from "hono";
import { type AppVariables, requireAdmin } from "../auth/guards";
import {
  type CredentialAdminService,
  type CredentialInput,
  CredentialRefusedError,
  parseCredentialInput,
} from "../credentials";
import type { ModelCatalogueReader } from "../model-catalogue";
import type { PackageStatusReader } from "../tenant-package";
import { defineRouteModule, type RouteModule } from "../transport/factory";

function vaultSecretInput(
  value: unknown,
  actorUserId: string,
): CredentialInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  const keyName = typeof body.keyName === "string" ? body.keyName.trim() : "";
  const secretValue = typeof body.value === "string" ? body.value : "";
  if (
    !keyName ||
    keyName.length > 128 ||
    /[\s\p{C}]/u.test(keyName) ||
    !secretValue
  )
    return null;
  const rawProvider =
    typeof body.provider === "string" ? body.provider.trim() : "";
  if (rawProvider.length > 128) return null;
  const label =
    typeof body.label === "string" && body.label.trim()
      ? body.label.trim().slice(0, 200)
      : undefined;
  const description =
    typeof body.description === "string" && body.description.trim()
      ? body.description.trim().slice(0, 500)
      : undefined;
  return {
    kind: "connector",
    provider: rawProvider || "custom",
    keyId: keyName,
    metadata: {
      source: "vault_request_secret",
      ...(label ? { label } : {}),
      ...(description ? { description } : {}),
    },
    plaintext: secretValue,
    actorUserId,
  };
}

export function createAdminCredentialRoutes(deps: {
  requireUser: MiddlewareHandler<{ Variables: AppVariables }>;
  credentialService?: CredentialAdminService;
  packageStatusReader?: PackageStatusReader;
  models?: ModelCatalogueReader;
}): RouteModule[] {
  const {
    requireUser,
    credentialService: svc,
    packageStatusReader,
    models,
  } = deps;
  const creds = new Hono<{ Variables: AppVariables }>();

  const withCreds =
    (
      fn: (
        c: Context<{ Variables: AppVariables }>,
        s: CredentialAdminService,
      ) => Promise<Response>,
    ) =>
    async (c: Context<{ Variables: AppVariables }>) => {
      const denied = requireAdmin(c);
      if (denied) return denied;
      if (!svc)
        return c.json({ error: "Credential storage is not configured." }, 503);
      try {
        return await fn(c, svc);
      } catch (error) {
        if (error instanceof CredentialRefusedError)
          return c.json({ error: error.message }, error.status);
        throw error;
      }
    };

  creds.get(
    "/credentials",
    requireUser,
    withCreds(async (c, s) =>
      c.json({ credentials: await s.list(), modelKey: s.modelKey }),
    ),
  );

  creds.post(
    "/credentials",
    requireUser,
    withCreds(async (c, s) => {
      const input = parseCredentialInput(
        await c.req.json().catch(() => null),
        c.var.actor.id,
        { secretField: "plaintext", modelKey: s.modelKey },
      );
      if (!input) return c.json({ error: "Credential input is invalid." }, 400);
      const credential = await s.create(input);
      if (input.kind === "model") void models?.refresh();
      return c.json({ credential }, 201);
    }),
  );

  creds.post(
    "/credentials/:credentialId/rotate",
    requireUser,
    withCreds(async (c, s) => {
      const input = parseCredentialInput(
        await c.req.json().catch(() => null),
        c.var.actor.id,
        { secretField: "plaintext" },
      );
      if (!input) return c.json({ error: "Credential input is invalid." }, 400);
      const credential = await s.rotate({
        ...input,
        previousCredentialId: c.req.param("credentialId") ?? "",
      });
      if (input.kind === "model") void models?.refresh();
      return c.json({ credential });
    }),
  );

  creds.post(
    "/credentials/:credentialId/revoke",
    requireUser,
    withCreds(async (c, s) => {
      const credential = await s.revoke(
        c.req.param("credentialId") ?? "",
        c.var.actor.id,
      );
      void models?.refresh();
      return c.json({ credential });
    }),
  );

  creds.get("/package", requireUser, async (c) => {
    const denied = requireAdmin(c);
    if (denied) return denied;
    if (!packageStatusReader)
      return c.json({ error: "Tenant package is not configured." }, 503);
    return c.json({ package: await packageStatusReader.active() });
  });

  const vault = new Hono<{ Variables: AppVariables }>();
  vault.post(
    "/secrets",
    requireUser,
    withCreds(async (c, s) => {
      const input = vaultSecretInput(
        await c.req.json().catch(() => null),
        c.var.actor.id,
      );
      if (!input)
        return c.json({ error: "Vault secret input is invalid." }, 400);
      const saved = await s.create(input);
      return c.json(
        {
          id: saved.id,
          credentialId: saved.id,
          keyName: saved.keyId,
          provider: saved.provider,
        },
        201,
      );
    }),
  );

  return [
    defineRouteModule({
      name: "admin-credentials",
      basePath: "/api/admin",
      trustTier: "admin-only",
      selfGuarded: true,
      router: creds,
    }),
    defineRouteModule({
      name: "vault-secrets",
      basePath: "/api/vault",
      trustTier: "admin-only",
      selfGuarded: true,
      router: vault,
    }),
  ];
}
