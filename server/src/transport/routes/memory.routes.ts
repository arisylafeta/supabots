import {
  MemoryNotFoundError,
  MemoryRefusedError,
  MemoryUnavailableError,
} from "../../memory/types";
import * as O from "../org";
import * as Sc from "../schemas";

const r = O.tagOp("Memory");
const M = "/people/:personId/memories";
const S = "/people/:personId/memory-sources";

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

const toMemory = (x: MemRow) => ({
  id: x.id,
  content: x.content,
  provenance: x.provenance,
  sourceId: x.sourceId ?? null,
  enabled: Boolean(x.enabled),
  reviewState: x.reviewState as "unreviewed" | "confirmed" | "edited",
  formedBy: x.formedBy as "person" | "import" | "bot" | "intelligence",
  formedByBotId: x.formedByAgentId ?? null,
  sourceApp: x.sourceApp ?? null,
  sourceRef: x.sourceRef ?? null,
  sourceLink: x.sourceLink ?? null,
  observedAt: O.toIsoString(x.observedAt),
  scope: (x.scope ??
    (x.formedBy === "person" ? "user_global" : "bot_private")) as
    | "user_global"
    | "bot_private",
  kind: (x.kind ?? "semantic") as "semantic" | "procedural" | "episodic",
  pinned: Boolean(x.pinned),
  supersededBy: x.supersededBy ?? null,
  isActive: x.isActive ?? true,
  createdAt: O.toIsoString(x.createdAt) ?? O.EPOCH_ISO,
  updatedAt: O.toIsoString(x.updatedAt) ?? O.EPOCH_ISO,
});

const toSource = (x: SrcRow) => ({
  id: x.id,
  botId: x.agentId,
  toolRef: x.toolRef,
  title: x.title,
  args: x.args ?? {},
  enabled: Boolean(x.enabled),
  syncStatus: x.syncStatus,
  syncError: x.syncError ?? null,
  lastSyncAt: O.toIsoString(x.lastSyncAt),
  nextSyncAt: O.toIsoString(x.nextSyncAt) ?? O.EPOCH_ISO,
  createdAt: O.toIsoString(x.createdAt) ?? O.EPOCH_ISO,
  updatedAt: O.toIsoString(x.updatedAt) ?? O.EPOCH_ISO,
});

const mapErr = (c: O.OrgContext, err: unknown) =>
  err instanceof MemoryNotFoundError
    ? O.notFound(c, err.message)
    : err instanceof MemoryRefusedError ||
        O.isNamedError(err, "PluginRefusedError")
      ? O.badRequest(c, err.message)
      : O.problem(
          c,
          503,
          err instanceof MemoryUnavailableError
            ? err.message
            : "Memory is unavailable. Try again.",
        );

type SrcRes = { imported?: number; source: SrcRow };
type ToolItem = {
  ref?: unknown;
  title?: unknown;
  description?: unknown;
  inputSchema?: unknown;
};

export interface MemoryRouteDeps {
  coworker?: {
    memory?: {
      store: {
        list(userId: string): Promise<readonly MemRow[]>;
        create(userId: string, input: unknown): Promise<MemRow>;
        update(userId: string, id: string, input: unknown): Promise<MemRow>;
        remove(userId: string, id: string): Promise<unknown>;
        sources(userId: string): Promise<readonly SrcRow[]>;
        setSourceEnabled(u: string, id: string, on: boolean): Promise<SrcRow>;
        removeSource(userId: string, id: string): Promise<unknown>;
      };
      ingestion: {
        createSource(userId: string, input: unknown): Promise<SrcRes>;
        sync(userId: string, id: string): Promise<SrcRes>;
        availableSources(
          u: string,
          botId: string,
        ): Promise<readonly ToolItem[]>;
      };
    };
  };
}

/** Org-scoped Memory & Memory Sources routes (10 chained routes). */
export function createMemoryRoutes(deps: MemoryRouteDeps) {
  const mem = deps.coworker?.memory;
  const run = O.svcRunner(
    mem,
    "Memory is not available on this deployment.",
    mapErr,
    "memory_unavailable",
  );
  const noMem = (c: O.OrgContext) =>
    O.notFound(c, "This memory could not be found.", "memory_not_found");
  const noSrc = (c: O.OrgContext) =>
    O.notFound(
      c,
      "This memory source could not be found.",
      "memory_source_not_found",
    );
  const runOr = <R1, R2>(
    c: O.OrgContext,
    missing: (ctx: O.OrgContext) => R1,
    fn: (m: NonNullable<typeof mem>) => Promise<R2>,
  ) => (mem ? run(c, fn) : missing(c));
  const self = O.selfOnlyMw;
  const syncRes = (s: SrcRes) => ({
    imported: s.imported ?? 0,
    source: toSource(s.source),
  });

  return O.orgFactory
    .createApp()
    .get(M, r.list("listMemories", "memories", Sc.memorySchema), self, (c) =>
      runOr(
        c,
        (x) => O.page(x, "memories", [] as ReturnType<typeof toMemory>[]),
        async (m) =>
          O.page(
            c,
            "memories",
            (await m.store.list(c.var.actor.id)).map(toMemory),
          ),
      ),
    )
    .post(
      M,
      r("createMemory", 201, Sc.createMemoryInputSchema, Sc.memorySchema),
      self,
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
      `${M}/:memoryId`,
      r("updateMemory", Sc.updateMemoryInputSchema, Sc.memorySchema),
      self,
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
    .delete(`${M}/:memoryId`, r("deleteMemory", 204), self, (c) =>
      runOr(c, noMem, async (m) => {
        await m.store.remove(c.var.actor.id, c.req.param("memoryId"));
        return c.body(null, 204);
      }),
    )
    .get(
      S,
      r.list("listMemorySources", "sources", Sc.memorySourceSchema),
      self,
      (c) =>
        runOr(
          c,
          (x) => O.page(x, "sources", [] as ReturnType<typeof toSource>[]),
          async (m) =>
            O.page(
              c,
              "sources",
              (await m.store.sources(c.var.actor.id)).map(toSource),
            ),
        ),
    )
    .post(
      S,
      r(
        "createMemorySource",
        201,
        Sc.createMemorySourceInputSchema,
        Sc.syncMemorySourceResponseSchema,
      ),
      self,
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
            return c.json(
              syncRes(
                await m.ingestion.createSource(c.var.actor.id, {
                  ...rest,
                  ...(botId !== undefined ? { agentId: botId } : {}),
                }),
              ),
              201,
            );
          },
        ),
    )
    .patch(
      `${S}/:memorySourceId`,
      r(
        "updateMemorySource",
        Sc.updateMemorySourceInputSchema,
        Sc.memorySourceSchema,
      ),
      self,
      (c) =>
        runOr(c, noSrc, async (m) => {
          const body = await O.readJsonObject(c);
          if (!body || typeof body.enabled !== "boolean")
            return O.badRequest(c, "Choose whether this source is enabled.");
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
    .delete(`${S}/:memorySourceId`, r("deleteMemorySource", 204), self, (c) =>
      runOr(c, noSrc, async (m) => {
        await m.store.removeSource(
          c.var.actor.id,
          c.req.param("memorySourceId"),
        );
        return c.body(null, 204);
      }),
    )
    .post(
      `${S}/:memorySourceId/sync`,
      r("syncMemorySource", Sc.syncMemorySourceResponseSchema),
      self,
      (c) =>
        runOr(c, noSrc, async (m) =>
          c.json(
            syncRes(
              await m.ingestion.sync(
                c.var.actor.id,
                c.req.param("memorySourceId"),
              ),
            ),
            200,
          ),
        ),
    )
    .get(
      "/bots/:botId/memory-source-tools",
      r.list("listMemorySourceTools", "tools", Sc.memorySourceToolSchema),
      (c) =>
        runOr(
          c,
          (x) =>
            O.page(
              x,
              "tools",
              [] as Array<{
                ref: string;
                title: string;
                description: string;
                inputSchema: Record<string, unknown>;
              }>,
            ),
          async (m) =>
            O.page(
              c,
              "tools",
              (
                await m.ingestion.availableSources(
                  c.var.actor.id,
                  c.req.param("botId"),
                )
              ).map((t) => ({
                ref: String(t.ref ?? ""),
                title: String(t.title ?? ""),
                description: String(t.description ?? ""),
                inputSchema: (t.inputSchema && typeof t.inputSchema === "object"
                  ? t.inputSchema
                  : {}) as Record<string, unknown>,
              })),
            ),
        ),
    );
}

export type MemoryRoutes = ReturnType<typeof createMemoryRoutes>;
