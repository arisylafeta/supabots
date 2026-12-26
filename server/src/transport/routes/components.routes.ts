import type { AgentProfileStore } from "../../agents/profile-store";
import { DATA_FUNCTIONS, dataFunction } from "../../components/functions";
import {
  checkComponentDecision,
  createComponentAuditor,
  executeComponentCall,
  handlePutCatalogue,
} from "../../components/route-handlers";
import type { ComponentStore } from "../../components/store";
import {
  ComponentNotFoundError,
  SandboxedPublicationRequiredError,
} from "../../components/store-types";
import type { TransportDeps } from "../deps";
import * as O from "../org";

const route = O.tagOp("Components");
const LEGACY_GONE =
  "Legacy sandboxed components have been retired in favor of Workspace Artifacts (/api/artifacts).";
const NO_CATALOG = "This Supabots does not keep a component catalogue.";

type CompRow = Awaited<ReturnType<ComponentStore["list"]>>[number] & {
  description?: string | null;
  source?: string | null;
  draft?: unknown;
  draftSource?: string | null;
};

const mapComponent = (r: CompRow) => ({
  name: r.name,
  title: r.title,
  kind: r.kind,
  published: r.published,
  publishedAt: r.publishedAt ?? null,
  description:
    r.description !== undefined
      ? r.description
      : (r.publishedDescription ?? null),
  source: r.source ?? null,
  draft:
    r.draft !== undefined
      ? r.draft
      : r.draftDescription !== undefined
        ? {
            title: r.title,
            description: r.draftDescription,
            source: r.draftSource ?? null,
          }
        : null,
  hasUnpublishedChanges: r.hasUnpublishedChanges ?? null,
  withheldFrom: r.withheldFrom ?? null,
  functions: r.functions ?? null,
  updatedBy: r.updatedBy ?? null,
  updatedAt: r.updatedAt,
});

/** Org-scoped Generative UI Component Catalogue, Data Functions & Bot Grants (15 chained routes). */
export function createComponentsRoutes(deps: TransportDeps) {
  const {
    componentStore: store,
    auditStore,
    agentProfileStore,
    hasLegacySandboxedStore,
  } = deps;
  const audit = createComponentAuditor(auditStore);
  const canUseBot = async (
    actor: Parameters<AgentProfileStore["get"]>[0],
    botId: string,
  ) =>
    agentProfileStore
      ? (await agentProfileStore.get(actor, botId)) !== null
      : true;
  const noCatalog = (c: O.OrgContext) =>
    O.unavail(c, NO_CATALOG, "components_not_configured");
  const run = O.svcRunner(
    store,
    NO_CATALOG,
    (c, error) => {
      if (error instanceof SandboxedPublicationRequiredError)
        return O.problem(c, 410, LEGACY_GONE);
      if (error instanceof ComponentNotFoundError)
        return O.notFound(c, error.message);
      throw error;
    },
    "components_not_configured",
    503,
  );

  async function answerComponent(c: O.OrgContext, name: string) {
    if (!store) return noCatalog(c);
    const found = (await store.list()).find((r) => r.name === name);
    return found
      ? c.json(mapComponent(found), 200)
      : O.notFound(c, "There is no such component.", "component_not_found");
  }

  const setPublication = (c: O.OrgContext, published: boolean) =>
    run(c, async (s) => {
      const name = c.req.param("componentId") ?? "";
      await (published
        ? s.publish(name, c.var.actor.email)
        : s.unpublish(name, c.var.actor.email));
      await audit(
        c,
        published ? "component.published" : "component.unpublished",
        name,
        {},
      );
      return answerComponent(c, name);
    });

  const mutateGrant = (c: O.OrgContext, grant: boolean) =>
    run(c, async (s) => {
      const name = c.req.param("componentId") ?? "";
      const botId = (c.req.param("botId") ?? "").trim();
      if (!botId) return O.badRequest(c, "The Bot is required.");
      await (grant
        ? s.grant(name, botId)
        : s.revoke(name, botId, c.var.actor.email));
      await audit(c, grant ? "component.granted" : "component.revoked", name, {
        bot: botId,
      });
      return c.body(null, 204);
    });

  const C = "/components/:componentId";
  const BC = "/bots/:botId/components/:componentId";

  return O.orgFactory
    .createApp()
    .get("/components", route("listComponents"), async (c) =>
      O.page(
        c,
        "components",
        store ? (await store.list()).map(mapComponent) : [],
      ),
    )
    .post("/components/announce", route("announceComponents"), async (c) => {
      if (!store) return c.json({ added: [] }, 200);
      const res = await handlePutCatalogue(c, { store, audit });
      if (res.status >= 400) return O.toProblemResponse(c, res);
      const data = (await res.json().catch(() => null)) as {
        added?: string[];
      } | null;
      return c.json({ added: data?.added ?? [] }, 200);
    })
    .get(C, route("getComponent"), (c) =>
      answerComponent(c, c.req.param("componentId")),
    )
    .delete(C, route("deleteComponent", 204), (c) =>
      hasLegacySandboxedStore ? O.problem(c, 410, LEGACY_GONE) : noCatalog(c),
    )
    .put(`${C}/draft`, route("replaceComponentDraft"), O.adminOnly(), (c) =>
      run(c, async (s) => {
        const name = c.req.param("componentId") ?? "";
        const body = await O.readJsonObject(c);
        const desc =
          typeof body?.description === "string" ? body.description.trim() : "";
        if (!desc) return O.badRequest(c, "A description is required.");
        await s.saveDraft(name, desc, c.var.actor.email);
        await audit(c, "component.draft_saved", name, {});
        return answerComponent(c, name);
      }),
    )
    .post(`${C}/publish`, route("publishComponent"), O.adminOnly(), (c) =>
      setPublication(c, true),
    )
    .post(`${C}/unpublish`, route("unpublishComponent"), O.adminOnly(), (c) =>
      setPublication(c, false),
    )
    .get(`${C}/functions`, route("listComponentFunctions"), async (c) => {
      if (!store) return O.page(c, "functions", []);
      const found = (await store.list()).find(
        (r) => r.name === c.req.param("componentId"),
      );
      if (!found)
        return O.notFound(
          c,
          "There is no such component.",
          "component_not_found",
        );
      const granted = new Set(found.functions ?? []);
      return O.page(
        c,
        "functions",
        DATA_FUNCTIONS.map((fn) => ({
          name: fn.name,
          description: fn.description,
          reads: fn.reads,
          granted: granted.has(fn.name),
        })),
      );
    })
    .put(
      `${C}/functions/:functionId`,
      route("grantComponentFunction"),
      O.adminOnly(),
      (c) =>
        run(c, async (s) => {
          const name = c.req.param("componentId") ?? "";
          const fn = dataFunction(c.req.param("functionId"));
          if (!fn)
            return O.badRequest(
              c,
              "A function this deployment ships is required.",
            );
          await s.grantFunction(name, fn.name, c.var.actor.email);
          await audit(c, "component.function_granted", name, {
            function: fn.name,
          });
          return c.json(
            {
              name: fn.name,
              description: fn.description,
              reads: fn.reads,
              granted: true,
            },
            200,
          );
        }),
    )
    .delete(
      `${C}/functions/:functionId`,
      route("revokeComponentFunction", 204),
      O.adminOnly(),
      (c) =>
        run(c, async (s) => {
          const name = c.req.param("componentId") ?? "";
          const fnName = c.req.param("functionId");
          if (!fnName.trim()) return O.badRequest(c, "A function is required.");
          await s.revokeFunction(name, fnName);
          await audit(c, "component.function_revoked", name, {
            function: fnName,
          });
          return c.body(null, 204);
        }),
    )
    .get("/bots/:botId/components", route("listBotComponents"), async (c) => {
      if (!store) return O.page(c, "components", []);
      const botId = c.req.param("botId");
      if (!(await canUseBot(c.var.actor, botId)))
        return O.notFound(c, "There is no such Bot.");
      return O.page(c, "components", await store.listForAgent(botId));
    })
    .put(BC, route("allowBotComponent", 204), O.adminOnly(), (c) =>
      mutateGrant(c, true),
    )
    .delete(BC, route("withholdBotComponent", 204), O.adminOnly(), (c) =>
      mutateGrant(c, false),
    )
    .post(`${BC}/check`, route("checkBotComponent"), async (c) => {
      if (!store) return noCatalog(c);
      const body = (await O.readJsonObject(c)) ?? {};
      const res = await checkComponentDecision(
        c,
        c.req.param("componentId"),
        c.req.param("botId").trim() || null,
        body.functions,
        { store, audit, canUseBot },
      );
      return res.ok
        ? c.json({ allowed: res.allowed, reason: res.reason }, 200)
        : O.problem(c, res.status, res.error);
    })
    .post(`${BC}/call`, route("callComponentFunction"), async (c) => {
      if (!store) return noCatalog(c);
      const body = (await O.readJsonObject(c)) ?? {};
      const res = await executeComponentCall(
        c,
        c.req.param("componentId"),
        {
          agentId: c.req.param("botId").trim(),
          functionName: typeof body.function === "string" ? body.function : "",
          rawArgs: body.arguments,
        },
        { store, audit, canUseBot },
      );
      if (!res.ok) return O.problem(c, res.status, res.error);
      return res.allowed
        ? c.json({ allowed: true, data: res.data ?? null, reason: null }, 200)
        : c.json({ allowed: false, data: null, reason: res.reason }, 200);
    });
}

export type ComponentsRoutes = ReturnType<typeof createComponentsRoutes>;
