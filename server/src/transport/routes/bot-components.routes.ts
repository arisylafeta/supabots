import type { AgentProfileStore } from "../../agents/profile-store";
import type { AuditStore } from "../../audit";
import {
  checkComponentDecision,
  createComponentAuditor,
  executeComponentCall,
} from "../../components/route-handlers";
import type { ComponentStore } from "../../components/store";
import { ComponentNotFoundError } from "../../components/store-types";
import * as O from "../org";

const route = O.tagOp("Components");

export interface BotComponentsRouteDeps {
  componentStore?: ComponentStore;
  auditStore?: AuditStore;
  agentProfileStore?: Pick<AgentProfileStore, "get">;
}

/** Org-scoped Bot Component Grants, Decision Check & Data Function Call routes (5 chained routes). */
export function createBotComponentsRoutes(deps: BotComponentsRouteDeps) {
  const { componentStore: store, auditStore, agentProfileStore } = deps;
  const audit = createComponentAuditor(auditStore);
  const canUseBot = async (
    actor: Parameters<AgentProfileStore["get"]>[0],
    botId: string,
  ) =>
    agentProfileStore
      ? (await agentProfileStore.get(actor, botId)) !== null
      : true;
  const noCatalog = (c: O.OrgContext) =>
    O.unavail(
      c,
      "This Supabots does not keep a component catalogue.",
      "components_not_configured",
    );

  async function mutateGrant(c: O.OrgContext, grant: boolean) {
    if (!store) return noCatalog(c);
    const name = c.req.param("componentId") ?? "";
    const botId = (c.req.param("botId") ?? "").trim();
    if (!botId) return O.problem(c, 400, "The Bot is required.");
    try {
      if (grant) await store.grant(name, botId);
      else await store.revoke(name, botId, c.var.actor.email);
    } catch (error) {
      if (error instanceof ComponentNotFoundError)
        return O.problem(c, 404, error.message);
      throw error;
    }
    await audit(c, grant ? "component.granted" : "component.revoked", name, {
      bot: botId,
    });
    return c.body(null, 204);
  }

  return O.orgFactory
    .createApp()
    .get("/bots/:botId/components", route("listBotComponents"), async (c) => {
      if (!store) return c.json({ components: [], nextCursor: null }, 200);
      const botId = c.req.param("botId");
      if (!(await canUseBot(c.var.actor, botId)))
        return O.problem(c, 404, "There is no such Bot.");
      return c.json(
        { components: await store.listForAgent(botId), nextCursor: null },
        200,
      );
    })
    .put(
      "/bots/:botId/components/:componentId",
      route("allowBotComponent", 204),
      O.adminOnly(),
      (c) => mutateGrant(c, true),
    )
    .delete(
      "/bots/:botId/components/:componentId",
      route("withholdBotComponent", 204),
      O.adminOnly(),
      (c) => mutateGrant(c, false),
    )
    .post(
      "/bots/:botId/components/:componentId/check",
      route("checkBotComponent"),
      async (c) => {
        if (!store) return noCatalog(c);
        const body = (await O.readJsonObject(c)) ?? {};
        const botId = c.req.param("botId").trim() || null;
        const res = await checkComponentDecision(
          c,
          c.req.param("componentId"),
          botId,
          body.functions,
          { store, audit, canUseBot },
        );
        return res.ok
          ? c.json({ allowed: res.allowed, reason: res.reason }, 200)
          : O.problem(c, res.status, res.error);
      },
    )
    .post(
      "/bots/:botId/components/:componentId/call",
      route("callComponentFunction"),
      async (c) => {
        if (!store) return noCatalog(c);
        const body = (await O.readJsonObject(c)) ?? {};
        const res = await executeComponentCall(
          c,
          c.req.param("componentId"),
          {
            agentId: c.req.param("botId").trim(),
            functionName:
              typeof body.function === "string" ? body.function : "",
            rawArgs: body.arguments,
          },
          { store, audit, canUseBot },
        );
        if (!res.ok) return O.problem(c, res.status, res.error);
        return res.allowed
          ? c.json({ allowed: true, data: res.data ?? null, reason: null }, 200)
          : c.json({ allowed: false, data: null, reason: res.reason }, 200);
      },
    );
}

export type BotComponentsRoutes = ReturnType<typeof createBotComponentsRoutes>;
