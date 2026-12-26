import { Hono, type MiddlewareHandler } from "hono";
import { createCapabilityChangeRoutes } from "../admin/capability-translate";
import { createNetworkAllowlistRoutes } from "../admin/network-routes";
import {
  createEnterpriseAdminRoutes,
  createProactiveAdminRoutes,
} from "../admin/routes";
import { sameToken } from "../agents/callback-token";
import {
  AuditQueryError,
  type AuditReader,
  type AuditStore,
  auditQueryFromUrl,
  DEPLOYMENT_INITIATOR,
  recordAuditEvent,
} from "../audit";
import { exportAuditCsv } from "../audit/export";
import { type AppVariables, requireAdmin } from "../auth/guards";
import type { IdentityProviderStore } from "../auth/identity-provider-store";
import type { DeploymentConfig } from "../config";
import type { CredentialAdminService } from "../credentials";
import type { ModelCatalogueReader } from "../model-catalogue";
import {
  changePersonRole,
  listPeoplePage,
  type PeopleStore,
  setPersonAccess,
} from "../people/store";
import type { RoutineRunner } from "../routines/runner";
import type { ModelCompleter } from "../routing/model";
import type { PackageStatusReader } from "../tenant-package";
import { defineRouteModule, type RouteModule } from "../transport/factory";
import type { ServerModule } from "./module";
import { createAdminCredentialRoutes } from "./routes-admin-credentials";

export function createAdminCoreModule(deps: {
  config: DeploymentConfig;
  requireUser: MiddlewareHandler<{ Variables: AppVariables }>;
  auditReader?: AuditReader;
  auditStore?: AuditStore;
  peopleStore?: PeopleStore;
  identityProviders?: IdentityProviderStore;
  credentialService?: CredentialAdminService;
  packageStatusReader?: PackageStatusReader;
  boundaryWriter?: ModelCompleter;
  models?: ModelCatalogueReader;
  routineRunner?: RoutineRunner;
}): ServerModule {
  const {
    config,
    requireUser,
    auditReader,
    auditStore,
    peopleStore,
    identityProviders,
    credentialService,
    packageStatusReader,
    boundaryWriter,
    models,
    routineRunner,
  } = deps;

  const admin = new Hono<{ Variables: AppVariables }>();
  const adminOnly: MiddlewareHandler<{ Variables: AppVariables }> = async (
    c,
    next,
  ) => requireAdmin(c) ?? (await next());
  admin.use("*", requireUser, adminOnly);

  admin.get("/status", (c) => c.json({ status: "ok" }));

  admin.get("/audit-events", async (c) => {
    if (!auditReader)
      return c.json({ error: "Audit logging is not configured." }, 503);
    try {
      const url = new URL(c.req.url);
      const format = url.searchParams.get("format");
      if (format && format !== "json" && format !== "csv") {
        return c.json(
          { error: 'Query parameter "format" must be "json" or "csv".' },
          400,
        );
      }
      if (format === "csv") {
        const exp = await exportAuditCsv(
          auditReader,
          auditStore,
          c.var.actor.id,
          auditQueryFromUrl(url),
        );
        c.header("Content-Type", "text/csv; charset=utf-8");
        c.header(
          "Content-Disposition",
          `attachment; filename="${exp.filename}"`,
        );
        if (exp.truncated)
          c.header("X-Audit-Export-Truncated", String(exp.rows));
        return c.body(exp.csv);
      }
      return c.json(await auditReader.list(auditQueryFromUrl(url)));
    } catch (error) {
      if (error instanceof AuditQueryError)
        return c.json({ error: error.message }, 400);
      throw error;
    }
  });

  admin.get("/people", async (c) => {
    const res = await listPeoplePage(peopleStore, new URL(c.req.url));
    return res.ok ? c.json(res.page) : c.json({ error: res.error }, res.status);
  });

  admin.post("/people/:userId/role", async (c) => {
    const role = (
      (await c.req.json().catch(() => null)) as { role?: unknown } | null
    )?.role;
    if (role !== "admin" && role !== "user")
      return c.json({ error: "A role of admin or user is required." }, 400);
    const res = await changePersonRole(
      peopleStore,
      auditStore,
      c.var.actor.id,
      c.req.param("userId"),
      role,
    );
    return res.ok
      ? c.json({ person: res.person })
      : c.json({ error: res.error }, res.status);
  });

  admin.post("/people/:userId/access", async (c) => {
    const revoked = (
      (await c.req.json().catch(() => null)) as { revoked?: unknown } | null
    )?.revoked;
    if (typeof revoked !== "boolean")
      return c.json({ error: "revoked must be true or false." }, 400);
    const res = await setPersonAccess(
      peopleStore,
      auditStore,
      c.var.actor.id,
      c.req.param("userId"),
      revoked,
    );
    return res.ok
      ? c.json({ person: res.person })
      : c.json({ error: res.error }, res.status);
  });

  admin.get("/identity-providers", async (c) =>
    !identityProviders
      ? c.json({ error: "Identity providers are not available." }, 503)
      : c.json({ providers: await identityProviders.list() }),
  );

  admin.delete("/identity-providers/:providerId", async (c) => {
    if (!identityProviders)
      return c.json({ error: "Identity providers are not available." }, 503);
    const providerId = c.req.param("providerId");
    if (!(await identityProviders.remove(providerId)))
      return c.json({ error: "There is no such provider." }, 404);
    if (auditStore) {
      await recordAuditEvent(auditStore, {
        eventType: "identity_provider.removed",
        targetType: "identity_provider",
        targetId: providerId,
        actorUserId: c.var.actor.id,
        payload: { removedBy: c.var.actor.email },
      });
    }
    return c.json({ removed: true });
  });

  const routes: RouteModule[] = [
    defineRouteModule({
      name: "admin-enterprise-network",
      basePath: "/api/admin/enterprise/network",
      trustTier: "admin-only",
      selfGuarded: true,
      router: createNetworkAllowlistRoutes({
        requireUser,
        ...(boundaryWriter ? { complete: boundaryWriter } : {}),
        ...(auditStore ? { auditStore } : {}),
        ...(auditReader ? { auditReader } : {}),
      }),
    }),
    defineRouteModule({
      name: "admin-enterprise-capabilities",
      basePath: "/api/admin/enterprise/capabilities",
      trustTier: "admin-only",
      selfGuarded: true,
      router: createCapabilityChangeRoutes({
        requireUser,
        ...(boundaryWriter ? { complete: boundaryWriter } : {}),
        ...(auditReader ? { auditReader } : {}),
      }),
    }),
    defineRouteModule({
      name: "admin-enterprise",
      basePath: "/api/admin/enterprise",
      trustTier: "admin-only",
      selfGuarded: true,
      router: createEnterpriseAdminRoutes(requireUser),
    }),
    defineRouteModule({
      name: "admin-proactive",
      basePath: "/api/admin/proactive",
      trustTier: "admin-only",
      selfGuarded: true,
      router: createProactiveAdminRoutes(requireUser),
    }),
    defineRouteModule({
      name: "admin-core",
      basePath: "/api/admin",
      trustTier: "admin-only",
      selfGuarded: true,
      router: admin,
    }),
    ...createAdminCredentialRoutes({
      requireUser,
      credentialService,
      packageStatusReader,
      models,
    }),
  ];

  if (routineRunner) {
    const internalRoutines = new Hono();
    internalRoutines.post("/run", async (c) => {
      const offered = c.req.header("authorization");
      const expected = config.workerSharedSecret
        ? `Bearer ${config.workerSharedSecret}`
        : null;
      if (!expected || !offered || !sameToken(offered, expected)) {
        if (auditStore) {
          try {
            await recordAuditEvent(auditStore, {
              eventType: "routines.dispatch_refused",
              targetType: "worker",
              initiator: DEPLOYMENT_INITIATOR,
              payload: {
                reason: !expected
                  ? "unconfigured"
                  : !offered
                    ? "missing-header"
                    : "mismatch",
                note: "A worker's bearer secret did not check out, so no routine run was dispatched.",
              },
            });
          } catch (error) {
            console.error(
              JSON.stringify({
                type: "routine-dispatch-audit-write-failed",
                error: String(error),
              }),
            );
          }
        }
        return c.json({ error: "This endpoint is the worker's." }, 401);
      }
      const routineRunId = (
        (await c.req.json().catch(() => null)) as {
          routineRunId?: unknown;
        } | null
      )?.routineRunId;
      if (typeof routineRunId !== "string" || !routineRunId.trim())
        return c.json({ error: "A routineRunId is required." }, 400);
      void routineRunner.run(routineRunId).catch(() => {});
      return c.json({ accepted: true }, 202);
    });
    routes.push(
      defineRouteModule({
        name: "internal-routines-run",
        basePath: "/internal/routines",
        trustTier: "machine-callback",
        selfGuarded: true,
        router: internalRoutines,
      }),
    );
  }

  return { name: "admin-core", routes };
}
