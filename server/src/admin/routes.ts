import { type Context, Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { type AppVariables, requireAdmin } from "../auth/guards";
import {
  batchSetCapabilities,
  deleteEnterpriseNetworkPolicy,
  ENTERPRISE_DAYS_ERROR,
  parseEnterpriseActionsLimit,
  parseEnterpriseDays,
  readCallerCapabilities,
  readEnterpriseComputerActions,
  readEnterpriseModelUsage,
  readEnterpriseOverview,
  readEnterpriseProactiveUsage,
  type ServiceOutcome,
  saveEnterpriseNetworkPolicy,
  stopEnterpriseInactiveComputers,
  stopEnterpriseMemberComputers,
  updateEnterpriseSetting,
} from "./enterprise-service";

export {
  ENTERPRISE_DAYS_ERROR,
  parseEnterpriseActionsLimit,
  parseEnterpriseDays,
};

const capabilityInput = z.strictObject({
  scopeKind: z.enum(["organization", "role", "group"]),
  scopeId: z.string().trim().max(200).default(""),
  capability: z.string(),
  allowed: z.boolean().nullable(),
});

const networkInput = z.strictObject({
  scopeKind: z.enum(["organization", "group"]),
  scopeId: z.string().trim().max(200).default(""),
  mode: z.enum(["allow_all", "defaults_plus_allowlist", "allowlist_only"]),
  rules: z.array(z.unknown()).max(5_000),
  locked: z.boolean().default(false),
  authoring: z
    .strictObject({
      source: z.literal("english"),
      text: z.string().trim().min(1).max(2_000),
    })
    .optional(),
});

function reply<T>(c: Context, outcome: ServiceOutcome<T>) {
  return outcome.ok
    ? c.json(outcome.data)
    : c.json({ error: outcome.detail }, outcome.status);
}

export function createEnterpriseAdminRoutes(
  requireUser: MiddlewareHandler<{ Variables: AppVariables }>,
) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.use("*", requireUser);
  routes.get("/me", async (c) =>
    c.json(await readCallerCapabilities(c.var.actor.id)),
  );
  routes.use("*", async (c, next) =>
    new URL(c.req.url).pathname.endsWith("/me")
      ? next()
      : (requireAdmin(c) ?? next()),
  );

  routes.get("/", async (c) => reply(c, await readEnterpriseOverview()));

  routes.put("/capabilities", async (c) => {
    const parsed = capabilityInput.safeParse(
      await c.req.json().catch(() => null),
    );
    if (!parsed.success) {
      return c.json(
        { error: "Name a capability, a scope and true, false or null." },
        400,
      );
    }
    const res = await batchSetCapabilities(c.var.actor, [parsed.data]);
    return res.ok
      ? c.json({ saved: res.data.saved[0] })
      : c.json({ error: res.detail }, res.status);
  });

  routes.put("/settings/:key", async (c) => {
    const raw = (await c.req.json().catch(() => null)) as {
      value?: unknown;
    } | null;
    return reply(
      c,
      await updateEnterpriseSetting(
        c.var.actor,
        c.req.param("key"),
        raw?.value,
      ),
    );
  });

  routes.put("/network", async (c) => {
    const parsed = networkInput.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return c.json(
        {
          error:
            issue?.path[0] === "authoring"
              ? 'authoring must be { source: "english", text } with text of at most 2000 characters.'
              : (issue?.message ?? "Invalid policy."),
        },
        400,
      );
    }
    return reply(
      c,
      await saveEnterpriseNetworkPolicy(c.var.actor, parsed.data),
    );
  });

  routes.delete("/network/:scopeKind", async (c) => {
    const kind = c.req.param("scopeKind");
    if (kind !== "organization" && kind !== "group")
      return c.json({ error: "organization or group." }, 400);
    const scopeId = kind === "group" ? (c.req.query("group") ?? "") : "";
    return reply(
      c,
      await deleteEnterpriseNetworkPolicy(c.var.actor, kind, scopeId),
    );
  });

  routes.get("/models/usage", async (c) =>
    reply(c, await readEnterpriseModelUsage(c.req.query("days") ?? null)),
  );
  routes.get("/actions", async (c) =>
    reply(c, await readEnterpriseComputerActions(c.req.query("limit") ?? null)),
  );
  routes.post("/people/:userId/terminate-computers", async (c) =>
    reply(
      c,
      await stopEnterpriseMemberComputers(c.var.actor, c.req.param("userId")),
    ),
  );
  routes.post("/computers/terminate-inactive", async (c) =>
    reply(c, await stopEnterpriseInactiveComputers()),
  );

  return routes;
}

export function createProactiveAdminRoutes(
  requireUser: MiddlewareHandler<{ Variables: AppVariables }>,
) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.use("*", requireUser);
  routes.get("/", async (c) => {
    const denied = requireAdmin(c);
    return (
      denied ??
      reply(c, await readEnterpriseProactiveUsage(c.req.query("days") ?? null))
    );
  });
  return routes;
}
