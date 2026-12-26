import type { AuditStore } from "../../audit/sink";
import { DATA_FUNCTIONS, dataFunction } from "../../components/functions";
import {
  createComponentAuditor,
  handlePutCatalogue,
} from "../../components/route-handlers";
import type { ComponentStore } from "../../components/store";
import {
  ComponentNotFoundError,
  SandboxedPublicationRequiredError,
} from "../../components/store-types";
import * as O from "../org";

const route = O.tagOp("Components");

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

const LEGACY_GONE =
  "Legacy sandboxed components have been retired in favor of Workspace Artifacts (/api/artifacts).";

export interface ComponentsRouteDeps {
  componentStore?: ComponentStore;
  auditStore?: AuditStore;
  hasLegacySandboxedStore?: boolean;
}

/** Org-scoped Generative UI Component Catalogue & Data Function routes (10 chained routes). */
export function createComponentsRoutes(deps: ComponentsRouteDeps) {
  const { componentStore: store, auditStore, hasLegacySandboxedStore } = deps;
  const audit = createComponentAuditor(auditStore);
  const noCatalog = (c: O.OrgContext) =>
    O.unavail(
      c,
      "This Supabots does not keep a component catalogue.",
      "components_not_configured",
    );

  const run = O.svcRunner(
    store,
    "This Supabots does not keep a component catalogue.",
    (c, error) => {
      if (error instanceof SandboxedPublicationRequiredError)
        return O.problem(c, 410, LEGACY_GONE);
      if (error instanceof ComponentNotFoundError)
        return O.problem(c, 404, error.message);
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
      : O.problem(c, 404, "There is no such component.", {
          code: "component_not_found",
        });
  }

  const setPublication = (c: O.OrgContext, published: boolean) =>
    run(c, async (s) => {
      const name = c.req.param("componentId") ?? "";
      if (published) await s.publish(name, c.var.actor.email);
      else await s.unpublish(name, c.var.actor.email);
      await audit(
        c,
        published ? "component.published" : "component.unpublished",
        name,
        {},
      );
      return answerComponent(c, name);
    });

  return O.orgFactory
    .createApp()
    .get("/components", route("listComponents"), async (c) =>
      c.json(
        {
          components: store ? (await store.list()).map(mapComponent) : [],
          nextCursor: null,
        },
        200,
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
    .get("/components/:componentId", route("getComponent"), (c) =>
      answerComponent(c, c.req.param("componentId")),
    )
    .delete("/components/:componentId", route("deleteComponent", 204), (c) =>
      hasLegacySandboxedStore ? O.problem(c, 410, LEGACY_GONE) : noCatalog(c),
    )
    .put(
      "/components/:componentId/draft",
      route("replaceComponentDraft"),
      O.adminOnly(),
      (c) =>
        run(c, async (s) => {
          const name = c.req.param("componentId") ?? "";
          const body = await O.readJsonObject(c);
          const desc =
            typeof body?.description === "string"
              ? body.description.trim()
              : "";
          if (!desc) return O.problem(c, 400, "A description is required.");
          await s.saveDraft(name, desc, c.var.actor.email);
          await audit(c, "component.draft_saved", name, {});
          return answerComponent(c, name);
        }),
    )
    .post(
      "/components/:componentId/publish",
      route("publishComponent"),
      O.adminOnly(),
      (c) => setPublication(c, true),
    )
    .post(
      "/components/:componentId/unpublish",
      route("unpublishComponent"),
      O.adminOnly(),
      (c) => setPublication(c, false),
    )
    .get(
      "/components/:componentId/functions",
      route("listComponentFunctions"),
      async (c) => {
        if (!store) return c.json({ functions: [], nextCursor: null }, 200);
        const found = (await store.list()).find(
          (r) => r.name === c.req.param("componentId"),
        );
        if (!found) {
          return O.problem(c, 404, "There is no such component.", {
            code: "component_not_found",
          });
        }
        const granted = new Set(found.functions ?? []);
        return c.json(
          {
            functions: DATA_FUNCTIONS.map((fn) => ({
              name: fn.name,
              description: fn.description,
              reads: fn.reads,
              granted: granted.has(fn.name),
            })),
            nextCursor: null,
          },
          200,
        );
      },
    )
    .put(
      "/components/:componentId/functions/:functionId",
      route("grantComponentFunction"),
      O.adminOnly(),
      (c) =>
        run(c, async (s) => {
          const name = c.req.param("componentId") ?? "";
          const fnName = c.req.param("functionId");
          const fn = dataFunction(fnName);
          if (!fn)
            return O.problem(
              c,
              400,
              "A function this deployment ships is required.",
            );
          await s.grantFunction(name, fnName, c.var.actor.email);
          await audit(c, "component.function_granted", name, {
            function: fnName,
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
      "/components/:componentId/functions/:functionId",
      route("revokeComponentFunction", 204),
      O.adminOnly(),
      (c) =>
        run(c, async (s) => {
          const name = c.req.param("componentId") ?? "";
          const fnName = c.req.param("functionId");
          if (!fnName.trim())
            return O.problem(c, 400, "A function is required.");
          await s.revokeFunction(name, fnName);
          await audit(c, "component.function_revoked", name, {
            function: fnName,
          });
          return c.body(null, 204);
        }),
    );
}

export type ComponentsRoutes = ReturnType<typeof createComponentsRoutes>;
