import {
  MemoryNotFoundError,
  MemoryRefusedError,
  MemoryUnavailableError,
} from "../../memory/types";
import * as O from "../org";

const route = O.tagOp("Memory");
type MemRow = {
  id: string;
  content: string;
  provenance: string;
  sourceId?: string | null;
  enabled: boolean;
  reviewState: string;
  formedBy: string;
  formedByAgentId?: string | null;
  sourceApp?: string | null;
  sourceRef?: string | null;
  sourceLink?: string | null;
  observedAt?: Date | string | null;
  scope?: string;
  kind?: string;
  pinned?: boolean;
  supersededBy?: string | null;
  isActive?: boolean;
  createdAt?: Date | string | null;
  updatedAt?: Date | string | null;
};
type SrcRow = {
  id: string;
  agentId: string;
  toolRef: string;
  title: string;
  args?: Record<string, unknown>;
  enabled: boolean;
  syncStatus: string;
  syncError?: string | null;
  lastSyncAt?: Date | string | null;
  nextSyncAt?: Date | string | null;
  createdAt?: Date | string | null;
  updatedAt?: Date | string | null;
};

const toMemory = (r: MemRow) => ({
  id: r.id,
  content: r.content,
  provenance: r.provenance,
  sourceId: r.sourceId ?? null,
  enabled: Boolean(r.enabled),
  reviewState: r.reviewState,
  formedBy: r.formedBy,
  formedByBotId: r.formedByAgentId ?? null,
  sourceApp: r.sourceApp ?? null,
  sourceRef: r.sourceRef ?? null,
  sourceLink: r.sourceLink ?? null,
  observedAt: O.toIsoString(r.observedAt),
  scope: r.scope ?? (r.formedBy === "person" ? "user_global" : "bot_private"),
  kind: r.kind ?? "semantic",
  pinned: Boolean(r.pinned),
  supersededBy: r.supersededBy ?? null,
  isActive: r.isActive ?? true,
  createdAt: O.toIsoString(r.createdAt) ?? O.EPOCH_ISO,
  updatedAt: O.toIsoString(r.updatedAt) ?? O.EPOCH_ISO,
});

const toSource = (r: SrcRow) => ({
  id: r.id,
  botId: r.agentId,
  toolRef: r.toolRef,
  title: r.title,
  args: r.args ?? {},
  enabled: Boolean(r.enabled),
  syncStatus: r.syncStatus,
  syncError: r.syncError ?? null,
  lastSyncAt: O.toIsoString(r.lastSyncAt),
  nextSyncAt: O.toIsoString(r.nextSyncAt) ?? O.EPOCH_ISO,
  createdAt: O.toIsoString(r.createdAt) ?? O.EPOCH_ISO,
  updatedAt: O.toIsoString(r.updatedAt) ?? O.EPOCH_ISO,
});

const mapErr = (c: O.OrgContext, err: unknown) =>
  err instanceof MemoryNotFoundError
    ? O.problem(c, 404, err.message)
    : err instanceof MemoryRefusedError ||
        O.isNamedError(err, "PluginRefusedError")
      ? O.problem(c, 400, err.message)
      : err instanceof MemoryUnavailableError
        ? O.problem(c, 503, err.message)
        : O.problem(c, 503, "Memory is unavailable. Try again.");

export interface MemoryRouteDeps {
  coworker?: {
    memory?: {
      store: {
        list(userId: string): Promise<readonly MemRow[]>;
        create(userId: string, input: unknown): Promise<MemRow>;
        update(userId: string, id: string, input: unknown): Promise<MemRow>;
        remove(userId: string, id: string): Promise<unknown>;
        sources(userId: string): Promise<readonly SrcRow[]>;
        setSourceEnabled(
          userId: string,
          id: string,
          enabled: boolean,
        ): Promise<SrcRow>;
        removeSource(userId: string, id: string): Promise<unknown>;
      };
      ingestion: {
        createSource(
          userId: string,
          input: unknown,
        ): Promise<{ imported?: number; source: SrcRow }>;
        sync(
          userId: string,
          id: string,
        ): Promise<{ imported?: number; source: SrcRow }>;
        availableSources(
          userId: string,
          botId: string,
        ): Promise<
          readonly {
            ref?: unknown;
            title?: unknown;
            description?: unknown;
            inputSchema?: unknown;
          }[]
        >;
      };
    };
  };
}

/** Org-scoped Memory & Memory Sources routes (10 chained routes). */
export function createMemoryRoutes(deps: MemoryRouteDeps) {
  const memory = deps.coworker?.memory;
  const run = O.svcRunner(
    memory,
    "Memory is not available on this deployment.",
    mapErr,
    "memory_unavailable",
  );
  const noMem = (c: O.OrgContext) =>
    O.problem(c, 404, "This memory could not be found.", {
      code: "memory_not_found",
    });
  const noSrc = (c: O.OrgContext) =>
    O.problem(c, 404, "This memory source could not be found.", {
      code: "memory_source_not_found",
    });
  const runOr = <R1, R2>(
    c: O.OrgContext,
    missing: (ctx: O.OrgContext) => R1,
    fn: (m: NonNullable<typeof memory>) => Promise<R2>,
  ) => (memory ? run(c, fn) : missing(c));

  return O.orgFactory
    .createApp()
    .get(
      "/people/:personId/memories",
      route("listMemories"),
      O.selfOnlyMw,
      (c) =>
        runOr(
          c,
          (x) => x.json({ memories: [], nextCursor: null }, 200),
          async (m) =>
            c.json(
              {
                memories: (await m.store.list(c.var.actor.id)).map(toMemory),
                nextCursor: null,
              },
              200,
            ),
        ),
    )
    .post(
      "/people/:personId/memories",
      route("createMemory", 201),
      O.selfOnlyMw,
      (c) =>
        run(c, async (m) =>
          c.json(
            toMemory(
              await m.store.create(
                c.var.actor.id,
                (await O.readJsonBody(c)) ?? {},
              ),
            ),
            201,
          ),
        ),
    )
    .patch(
      "/people/:personId/memories/:memoryId",
      route("updateMemory"),
      O.selfOnlyMw,
      (c) =>
        runOr(c, noMem, async (m) =>
          c.json(
            toMemory(
              await m.store.update(
                c.var.actor.id,
                c.req.param("memoryId"),
                (await O.readJsonBody(c)) ?? {},
              ),
            ),
            200,
          ),
        ),
    )
    .delete(
      "/people/:personId/memories/:memoryId",
      route("deleteMemory", 204),
      O.selfOnlyMw,
      (c) =>
        runOr(c, noMem, async (m) => {
          await m.store.remove(c.var.actor.id, c.req.param("memoryId"));
          return c.body(null, 204);
        }),
    )
    .get(
      "/people/:personId/memory-sources",
      route("listMemorySources"),
      O.selfOnlyMw,
      (c) =>
        runOr(
          c,
          (x) => x.json({ sources: [], nextCursor: null }, 200),
          async (m) =>
            c.json(
              {
                sources: (await m.store.sources(c.var.actor.id)).map(toSource),
                nextCursor: null,
              },
              200,
            ),
        ),
    )
    .post(
      "/people/:personId/memory-sources",
      route("createMemorySource", 201),
      O.selfOnlyMw,
      (c) =>
        runOr(
          c,
          (x) =>
            O.notAvailable(
              x,
              "Memory sources are not available on this deployment.",
              "memory_unavailable",
            ),
          async (m) => {
            const { botId, ...rest } = (await O.readJsonObject(c)) ?? {};
            const created = await m.ingestion.createSource(c.var.actor.id, {
              ...rest,
              ...(botId !== undefined ? { agentId: botId } : {}),
            });
            return c.json(
              {
                imported: created.imported ?? 0,
                source: toSource(created.source),
              },
              201,
            );
          },
        ),
    )
    .patch(
      "/people/:personId/memory-sources/:memorySourceId",
      route("updateMemorySource"),
      O.selfOnlyMw,
      (c) =>
        runOr(c, noSrc, async (m) => {
          const body = await O.readJsonObject(c);
          if (!body || typeof body.enabled !== "boolean")
            return O.problem(c, 400, "Choose whether this source is enabled.");
          return c.json(
            toSource(
              await m.store.setSourceEnabled(
                c.var.actor.id,
                c.req.param("memorySourceId"),
                body.enabled,
              ),
            ),
            200,
          );
        }),
    )
    .delete(
      "/people/:personId/memory-sources/:memorySourceId",
      route("deleteMemorySource", 204),
      O.selfOnlyMw,
      (c) =>
        runOr(c, noSrc, async (m) => {
          await m.store.removeSource(
            c.var.actor.id,
            c.req.param("memorySourceId"),
          );
          return c.body(null, 204);
        }),
    )
    .post(
      "/people/:personId/memory-sources/:memorySourceId/sync",
      route("syncMemorySource"),
      O.selfOnlyMw,
      (c) =>
        runOr(c, noSrc, async (m) => {
          const s = await m.ingestion.sync(
            c.var.actor.id,
            c.req.param("memorySourceId"),
          );
          return c.json(
            { imported: s.imported ?? 0, source: toSource(s.source) },
            200,
          );
        }),
    )
    .get(
      "/bots/:botId/memory-source-tools",
      route("listMemorySourceTools"),
      (c) =>
        runOr(
          c,
          (x) => x.json({ tools: [], nextCursor: null }, 200),
          async (m) => {
            const tools = await m.ingestion.availableSources(
              c.var.actor.id,
              c.req.param("botId"),
            );
            return c.json(
              {
                tools: tools.map((t) => ({
                  ref: String(t.ref ?? ""),
                  title: String(t.title ?? ""),
                  description: String(t.description ?? ""),
                  inputSchema:
                    t.inputSchema && typeof t.inputSchema === "object"
                      ? t.inputSchema
                      : {},
                })),
                nextCursor: null,
              },
              200,
            );
          },
        ),
    );
}

export type MemoryRoutes = ReturnType<typeof createMemoryRoutes>;
