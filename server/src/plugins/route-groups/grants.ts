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

const GRANT_REQ_ERR = "A kind, a ref and a Bot are required.";

function validateGrantFields(
  raw: {
    kind?: unknown;
    ref?: unknown;
    agentId?: unknown;
    approval?: unknown;
  } | null,
) {
  return typeof raw?.kind === "string" &&
    typeof raw.ref === "string" &&
    raw.ref.trim() &&
    typeof raw.agentId === "string" &&
    raw.agentId.trim()
    ? {
        kind: raw.kind,
        ref: raw.ref,
        agentId: raw.agentId,
        approval: raw.approval,
      }
    : null;
}

const isPlainObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" &&
  v !== null &&
  !Array.isArray(v) &&
  Object.getPrototypeOf(v) === Object.prototype;

/** Granting/revoking tools and calling tools — delegates to Layer 2 `direct-grants`. */
export function mountGrantRoutes(ctx: PluginRouteContext) {
  const { routes, store, requireUser, canUseBot } = ctx;
  const svc = createDirectPluginGrantsService(ctx);

  routes.post("/grants", requireUser, async (c) => {
    const g = validateGrantFields(
      (await c.req.json().catch(() => null)) as Record<string, unknown> | null,
    );
    return g
      ? sendDirectOutcome(c, await svc.grantOne(c.var.actor, g))
      : c.json({ error: GRANT_REQ_ERR }, 400);
  });

  routes.delete("/grants", requireUser, async (c) => {
    const g = validateGrantFields({
      kind: c.req.query("kind"),
      ref: c.req.query("ref"),
      agentId: c.req.query("agentId"),
    });
    return g
      ? sendDirectOutcome(c, await svc.revokeOne(c.var.actor, g), { ok: true })
      : c.json({ error: GRANT_REQ_ERR }, 400);
  });

  routes.post("/for/:agentId/apps/:app/grants", requireUser, async (c) => {
    const res = await svc.batchUpdate(
      c.var.actor,
      c.req.param("agentId"),
      c.req.param("app"),
      await c.req.json().catch(() => null),
    );
    return sendDirectOutcome(
      c,
      res,
      res.ok ? { ok: true, ...res.data } : undefined,
    );
  });

  routes.get("/for/:agentId", requireUser, async (c) =>
    sendDirectOutcome(
      c,
      await svc.listForBot(c.var.actor, c.req.param("agentId")),
    ),
  );

  routes.post("/call", requireUser, async (c) => {
    const b = (await c.req.json().catch(() => null)) as {
      ref?: unknown;
      args?: unknown;
      agentId?: unknown;
    } | null;
    if (
      typeof b?.ref !== "string" ||
      !b.ref.trim() ||
      typeof b.agentId !== "string" ||
      !b.agentId.trim()
    )
      return c.json({ error: "A tool and a Bot are required." }, 400);
    if (b.args !== undefined && !isPlainObj(b.args))
      return c.json({ error: "Tool arguments must be an object." }, 400);
    if (!(await canUseBot(c.var.actor, b.agentId)))
      return c.json({ error: "There is no such Bot." }, 404);
    try {
      return c.json(
        await store.callTool({
          ref: b.ref,
          args: b.args ?? {},
          botId: b.agentId,
          actorId: c.var.actor.id,
          initiator: PERSON_INITIATOR,
        }),
      );
    } catch (error) {
      if (error instanceof PluginRefusedError)
        return c.json({ error: error.message, rule: error.rule }, 403);
      if (error instanceof CatalogueEntryUnknownError)
        return c.json({ error: error.message }, 404);
      if (isDeploymentFault(error)) {
        return c.json(
          {
            error:
              "That tool isn't set up correctly. Ask an admin to check the server it belongs to.",
          },
          500,
        );
      }
      return c.json(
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
