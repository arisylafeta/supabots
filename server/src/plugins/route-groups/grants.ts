import { PERSON_INITIATOR } from "../../audit/events";
import { sendDirectOutcome } from "../direct-context";
import { createDirectPluginGrantsService } from "../direct-grants";
import {
  CatalogueEntryUnknownError,
  isDeploymentFault,
  PluginRefusedError,
} from "../store";
import type { PluginRouteContext } from "./context";
import { sharedGrantApproval } from "./grants-policy";

export { sharedGrantApproval };

/** Granting/revoking tools and calling tools — delegates to Layer 2 `direct-grants`. */
export function mountGrantRoutes(ctx: PluginRouteContext) {
  const { routes, store, requireUser, canUseBot } = ctx;
  const service = createDirectPluginGrantsService(ctx);

  routes.post("/grants", requireUser, async (context) => {
    const body = (await context.req.json().catch(() => null)) as {
      kind?: string;
      ref?: string;
      agentId?: string;
      approval?: unknown;
    } | null;
    if (!body?.kind || !body.ref?.trim() || !body.agentId?.trim()) {
      return context.json(
        { error: "A kind (mcp or skill), ref and Bot are required." },
        400,
      );
    }
    return sendDirectOutcome(
      context,
      await service.grantOne(context.var.actor, {
        kind: body.kind,
        ref: body.ref,
        agentId: body.agentId,
        approval: body.approval,
      }),
    );
  });

  routes.delete("/grants", requireUser, async (context) => {
    const body = (await context.req.json().catch(() => null)) as {
      kind?: string;
      ref?: string;
      agentId?: string;
    } | null;
    if (!body?.kind || !body.ref?.trim() || !body.agentId?.trim()) {
      return context.json(
        { error: "A kind (mcp or skill), ref and Bot are required." },
        400,
      );
    }
    return sendDirectOutcome(
      context,
      await service.revokeOne(context.var.actor, {
        kind: body.kind,
        ref: body.ref,
        agentId: body.agentId,
      }),
      { ok: true },
    );
  });

  routes.post(
    "/for/:agentId/apps/:app/grants",
    requireUser,
    async (context) => {
      const res = await service.batchUpdate(
        context.var.actor,
        context.req.param("agentId"),
        context.req.param("app"),
        await context.req.json().catch(() => null),
      );
      return sendDirectOutcome(
        context,
        res,
        res.ok ? { ok: true, ...res.data } : undefined,
      );
    },
  );

  routes.get("/for/:agentId", requireUser, async (context) =>
    sendDirectOutcome(
      context,
      await service.listForBot(context.var.actor, context.req.param("agentId")),
    ),
  );

  routes.post("/call", requireUser, async (context) => {
    const body = (await context.req.json().catch(() => null)) as {
      ref?: string;
      args?: Record<string, unknown>;
      agentId?: string;
    } | null;
    if (
      typeof body?.ref !== "string" ||
      !body.ref.trim() ||
      typeof body.agentId !== "string" ||
      !body.agentId.trim()
    ) {
      return context.json({ error: "A tool and a Bot are required." }, 400);
    }
    if (
      body.args !== undefined &&
      (typeof body.args !== "object" ||
        body.args === null ||
        Array.isArray(body.args) ||
        Object.getPrototypeOf(body.args) !== Object.prototype)
    ) {
      return context.json({ error: "Tool arguments must be an object." }, 400);
    }
    if (!(await canUseBot(context.var.actor, body.agentId))) {
      return context.json({ error: "There is no such Bot." }, 404);
    }
    try {
      const result = await store.callTool({
        ref: body.ref,
        args: body.args ?? {},
        botId: body.agentId,
        actorId: context.var.actor.id,
        initiator: PERSON_INITIATOR,
      });
      return context.json(result);
    } catch (error) {
      if (error instanceof PluginRefusedError) {
        return context.json({ error: error.message, rule: error.rule }, 403);
      }
      if (error instanceof CatalogueEntryUnknownError) {
        return context.json({ error: error.message }, 404);
      }
      if (isDeploymentFault(error)) {
        return context.json(
          {
            error:
              "That tool isn't set up correctly. Ask an admin to check the server it belongs to.",
          },
          500,
        );
      }
      return context.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "The server did not answer.",
          failed: true,
        },
        502,
      );
    }
  });
}
