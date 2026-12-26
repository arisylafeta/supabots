import type { Context, MiddlewareHandler } from "hono";
import { Hono } from "hono";
import type { AuditStore } from "../audit";
import type { AppVariables } from "../auth/guards";
import type { SharedUseStore } from "../plugins/shared-use-store";
import {
  type AgentOpOutcome,
  classifyAgentStoreError,
  createAgentOps,
  parseAgentInput,
  recordBotAudit,
} from "./direct-helpers";
import type { AgentProfileStore } from "./profile-store";

export { parseAgentInput };

export function createAgentRoutes(
  store: AgentProfileStore,
  requireUser: MiddlewareHandler<{ Variables: AppVariables }>,
  auditStore?: AuditStore,
  handoff?: {
    enabled: boolean;
    reachableFrom: (agentId: string) => Promise<readonly string[]>;
    canHandOn?: (agentId: string) => Promise<boolean | undefined>;
  },
  builtInAvailable = true,
  sharedUse?: SharedUseStore,
  isolation?: { available: boolean },
) {
  const isolationAvailable = isolation?.available ?? false;
  const ops = createAgentOps({
    store,
    isolationAvailable,
    auditStore,
    sharedUse,
  });
  const routes = new Hono<{ Variables: AppVariables }>();

  const errOf = (
    c: Context,
    r: Extract<AgentOpOutcome<never>, { ok: false }>,
  ) => c.json({ error: r.detail, ...(r.extra ?? {}) }, r.status);

  const toggle =
    (kind: "hidden" | "pinned", value: boolean) =>
    async (c: Context<{ Variables: AppVariables }>) => {
      const r = await ops.toggleFlag(
        c.var.actor,
        c.req.param("agentId") ?? "",
        kind,
        value,
        false,
      );
      return r.ok ? c.body(null, 204) : errOf(c, r);
    };

  routes.post("/:agentId/declined", requireUser, async (c) => {
    const agentId = c.req.param("agentId");
    const body = (await c.req.json().catch(() => null)) as {
      reason?: unknown;
      request?: unknown;
    } | null;
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    if (!reason) return c.json({ error: "A reason is required." }, 400);
    if (!(await store.get(c.var.actor, agentId)))
      return c.json({ error: "Couldn't find that Bot." }, 404);
    await recordBotAudit(auditStore, c.var.actor, "bot.declined", agentId, {
      reason: reason.slice(0, 500),
      ...(typeof body?.request === "string" && body.request.trim()
        ? { request: body.request.trim().slice(0, 500) }
        : {}),
      reportedBy: "the Bot itself",
    });
    return c.json({ recorded: true });
  });

  routes.get("/", requireUser, async (c) => {
    const r = await ops.list(c.var.actor, c.req.query("hidden") === "true");
    return r.ok ? c.json({ agents: r.data }) : errOf(c, r);
  });

  routes.get("/capabilities", requireUser, (c) =>
    c.json({ capabilities: { builtInAvailable, isolationAvailable } }),
  );

  routes.get("/:agentId", requireUser, async (c) => {
    const r = await ops.get(c.var.actor, c.req.param("agentId"));
    return r.ok ? c.json({ agent: r.data }) : errOf(c, r);
  });

  routes.post("/", requireUser, async (c) => {
    const r = await ops.create(
      c.var.actor,
      await c.req.json().catch(() => null),
    );
    return r.ok ? c.json({ agent: r.data }, 201) : errOf(c, r);
  });

  routes.patch("/:agentId", requireUser, async (c) => {
    const r = await ops.update(
      c.var.actor,
      c.req.param("agentId"),
      await c.req.json().catch(() => null),
    );
    return r.ok
      ? c.json({
          agent: r.data.bot,
          ...(r.data.sharedApps !== undefined
            ? { sharedApps: r.data.sharedApps }
            : {}),
        })
      : errOf(c, r);
  });

  routes.patch("/:agentId/avatar", requireUser, async (c) => {
    const r = await ops.updateAvatar(
      c.var.actor,
      c.req.param("agentId"),
      await c.req.json().catch(() => null),
    );
    return r.ok ? c.json({ agent: r.data }) : errOf(c, r);
  });

  routes.post("/:agentId/duplicate", requireUser, async (c) => {
    const r = await ops.duplicate(c.var.actor, c.req.param("agentId"));
    return r.ok ? c.json({ agent: r.data }, 201) : errOf(c, r);
  });

  routes.post("/:agentId/hide", requireUser, toggle("hidden", true));
  routes.post("/:agentId/unhide", requireUser, toggle("hidden", false));
  routes.post("/:agentId/pin", requireUser, toggle("pinned", true));
  routes.post("/:agentId/unpin", requireUser, toggle("pinned", false));

  routes.delete("/:agentId", requireUser, async (c) => {
    const r = await ops.remove(c.var.actor, c.req.param("agentId"));
    return r.ok ? c.body(null, 204) : errOf(c, r);
  });

  routes.get("/:agentId/handoff", requireUser, async (c) => {
    const agentId = c.req.param("agentId");
    if (!agentId.trim()) return c.json({ error: "A Bot id is required." }, 400);
    try {
      if (!(await store.get(c.var.actor, agentId)))
        return c.json({ error: "Couldn't find that Bot." }, 404);
      return c.json({
        handoff: {
          enabled: handoff?.enabled ?? false,
          canGrant: c.var.actor.role === "admin",
          reachable: handoff ? await handoff.reachableFrom(agentId) : [],
          grantable: handoff?.canHandOn
            ? ((await handoff.canHandOn(agentId)) ?? false)
            : false,
        },
      });
    } catch (error) {
      const classified = classifyAgentStoreError(error);
      if (classified)
        return c.json(
          { error: classified.detail, ...(classified.extra ?? {}) },
          classified.status,
        );
      throw error;
    }
  });

  return routes;
}
