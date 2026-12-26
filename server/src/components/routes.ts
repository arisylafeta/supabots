import type { Context, MiddlewareHandler } from "hono";
import { Hono } from "hono";
import type { BotAccessCheck } from "../agents/profile-policy";
import type { AuditStore } from "../audit";
import { type AppVariables, requireAdmin } from "../auth/guards";
import { DATA_FUNCTIONS, dataFunction } from "./functions";
import {
  createComponentAuditor,
  handlePostCall,
  handlePostDecision,
  handlePutCatalogue,
  readJsonBody,
} from "./route-handlers";
import {
  ComponentNotFoundError,
  type ComponentStore,
  SandboxedPublicationRequiredError,
} from "./store-types";

export { PERSONAL_GRANTED_BY } from "./route-handlers";

const LEGACY_GONE =
  "Legacy sandboxed components have been retired in favor of Workspace Artifacts (/api/artifacts).";

export function createComponentRoutes(
  store: ComponentStore,
  requireUser: MiddlewareHandler<{ Variables: AppVariables }>,
  auditStore: AuditStore | undefined,
  canUseBot: BotAccessCheck,
) {
  const routes = new Hono<{ Variables: AppVariables }>();
  const audit = createComponentAuditor(auditStore);
  const adminWrap =
    (fn: (c: Context<{ Variables: AppVariables }>) => Promise<Response>) =>
    async (c: Context<{ Variables: AppVariables }>) => {
      const forbidden = requireAdmin(c);
      if (forbidden) return forbidden;
      try {
        return await fn(c);
      } catch (error) {
        if (error instanceof SandboxedPublicationRequiredError)
          return c.json({ error: LEGACY_GONE }, 410);
        if (error instanceof ComponentNotFoundError)
          return c.json({ error: error.message }, 404);
        throw error;
      }
    };

  routes.get("/", requireUser, async (c) =>
    c.json({ components: await store.list() }),
  );
  routes.put("/catalogue", requireUser, (c) =>
    handlePutCatalogue(c, { store, audit }),
  );
  routes.get("/for-agent/:agentId", requireUser, async (c) => {
    const agentId = c.req.param("agentId");
    if (!(await canUseBot(c.var.actor, agentId)))
      return c.json({ error: "There is no such Bot." }, 404);
    return c.json({ components: await store.listForAgent(agentId) });
  });
  routes.post("/:name/decision", requireUser, (c) =>
    handlePostDecision(c, c.req.param("name"), { store, audit, canUseBot }),
  );
  routes.get("/functions", requireUser, (c) =>
    c.json({
      functions: DATA_FUNCTIONS.map(({ name, description, reads }) => ({
        name,
        description,
        reads,
      })),
    }),
  );
  routes.post("/:name/call", requireUser, (c) =>
    handlePostCall(c, c.req.param("name"), { store, audit, canUseBot }),
  );

  routes.post(
    "/:name/functions",
    requireUser,
    adminWrap(async (c) => {
      const name = c.req.param("name") ?? "";
      const body = await readJsonBody(c);
      const fn = typeof body?.function === "string" ? body.function : "";
      if (!fn || !dataFunction(fn))
        return c.json(
          { error: "A function this deployment ships is required." },
          400,
        );
      await store.grantFunction(name, fn, c.var.actor.email);
      await audit(c, "component.function_granted", name, { function: fn });
      return c.json({ granted: true });
    }),
  );

  routes.delete(
    "/:name/functions/:function",
    requireUser,
    adminWrap(async (c) => {
      const name = c.req.param("name") ?? "";
      const fn = c.req.param("function") ?? "";
      if (!fn.trim()) return c.json({ error: "A function is required." }, 400);
      await store.revokeFunction(name, fn);
      await audit(c, "component.function_revoked", name, { function: fn });
      return c.json({ revoked: true });
    }),
  );

  routes.post(
    "/:name/grants",
    requireUser,
    adminWrap(async (c) => {
      const name = c.req.param("name") ?? "";
      const body = await readJsonBody(c);
      const agentId =
        typeof body?.agentId === "string" ? body.agentId.trim() : "";
      if (!agentId) return c.json({ error: "The Bot is required." }, 400);
      await store.grant(name, agentId);
      await audit(c, "component.granted", name, { bot: agentId });
      return c.json({ granted: true });
    }),
  );

  routes.delete(
    "/:name/grants/:agentId",
    requireUser,
    adminWrap(async (c) => {
      const name = c.req.param("name") ?? "";
      const agentId = c.req.param("agentId") ?? "";
      if (!agentId.trim()) return c.json({ error: "The Bot is required." }, 400);
      await store.revoke(name, agentId, c.var.actor.email);
      await audit(c, "component.revoked", name, { bot: agentId });
      return c.json({ revoked: true });
    }),
  );

  routes.post(
    "/:name/publication",
    requireUser,
    adminWrap(async (c) => {
      const name = c.req.param("name") ?? "";
      const body = await readJsonBody(c);
      if (typeof body?.published !== "boolean")
        return c.json({ error: "published must be true or false." }, 400);
      if (body.published) await store.publish(name, c.var.actor.email);
      else await store.unpublish(name, c.var.actor.email);
      await audit(
        c,
        body.published ? "component.published" : "component.unpublished",
        name,
        {},
      );
      return c.json({ published: body.published });
    }),
  );

  routes.put(
    "/:name/draft",
    requireUser,
    adminWrap(async (c) => {
      const name = c.req.param("name") ?? "";
      const body = await readJsonBody(c);
      const description =
        typeof body?.description === "string" ? body.description.trim() : "";
      if (!description)
        return c.json({ error: "A description is required." }, 400);
      await store.saveDraft(name, description, c.var.actor.email);
      await audit(c, "component.draft_saved", name, {});
      return c.json({ saved: true });
    }),
  );

  return routes;
}
