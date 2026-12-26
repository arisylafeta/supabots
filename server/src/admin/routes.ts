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

function reply<T>(context: Context, outcome: ServiceOutcome<T>) {
  return outcome.ok
    ? context.json(outcome.data)
    : context.json({ error: outcome.detail }, outcome.status);
}

export function createEnterpriseAdminRoutes(
  requireUser: MiddlewareHandler<{ Variables: AppVariables }>,
) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.use("*", requireUser);

  routes.get("/me", async (context) =>
    context.json(await readCallerCapabilities(context.var.actor.id)),
  );

  routes.use("*", async (context, next) => {
    if (new URL(context.req.url).pathname.endsWith("/me")) return next();
    const denied = requireAdmin(context);
    return denied ?? next();
  });

  routes.get("/", async (context) =>
    reply(context, await readEnterpriseOverview()),
  );

  routes.put("/capabilities", async (context) => {
    const parsed = capabilityInput.safeParse(
      await context.req.json().catch(() => null),
    );
    if (!parsed.success) {
      return context.json(
        { error: "Name a capability, a scope and true, false or null." },
        400,
      );
    }
    const res = await batchSetCapabilities(context.var.actor, [parsed.data]);
    if (!res.ok) return context.json({ error: res.detail }, res.status);
    return context.json({ saved: res.data.saved[0] });
  });

  routes.put("/settings/:key", async (context) => {
    const raw = (await context.req.json().catch(() => null)) as {
      value?: unknown;
    } | null;
    return reply(
      context,
      await updateEnterpriseSetting(
        context.var.actor,
        context.req.param("key"),
        raw?.value,
      ),
    );
  });

  routes.put("/network", async (context) => {
    const parsed = networkInput.safeParse(
      await context.req.json().catch(() => null),
    );
    if (!parsed.success) {
      return context.json(
        {
          error:
            parsed.error.issues[0]?.path[0] === "authoring"
              ? 'authoring must be { source: "english", text } with text of at most 2000 characters.'
              : (parsed.error.issues[0]?.message ?? "Invalid policy."),
        },
        400,
      );
    }
    return reply(
      context,
      await saveEnterpriseNetworkPolicy(context.var.actor, parsed.data),
    );
  });

  routes.delete("/network/:scopeKind", async (context) => {
    const scopeKind = context.req.param("scopeKind");
    if (scopeKind !== "organization" && scopeKind !== "group") {
      return context.json({ error: "organization or group." }, 400);
    }
    const scopeId =
      scopeKind === "group" ? (context.req.query("group") ?? "") : "";
    return reply(
      context,
      await deleteEnterpriseNetworkPolicy(
        context.var.actor,
        scopeKind,
        scopeId,
      ),
    );
  });

  routes.get("/models/usage", async (context) =>
    reply(
      context,
      await readEnterpriseModelUsage(context.req.query("days") ?? null),
    ),
  );

  routes.get("/actions", async (context) =>
    reply(
      context,
      await readEnterpriseComputerActions(context.req.query("limit") ?? null),
    ),
  );

  routes.post("/people/:userId/terminate-computers", async (context) =>
    reply(
      context,
      await stopEnterpriseMemberComputers(
        context.var.actor,
        context.req.param("userId"),
      ),
    ),
  );

  routes.post("/computers/terminate-inactive", async (context) =>
    reply(context, await stopEnterpriseInactiveComputers()),
  );

  return routes;
}

export function createProactiveAdminRoutes(
  requireUser: MiddlewareHandler<{ Variables: AppVariables }>,
) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.use("*", requireUser);

  routes.get("/", async (context) => {
    const denied = requireAdmin(context);
    if (denied) return denied;
    return reply(
      context,
      await readEnterpriseProactiveUsage(context.req.query("days") ?? null),
    );
  });

  return routes;
}
