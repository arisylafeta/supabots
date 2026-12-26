import {
  MemoryNotFoundError,
  MemoryRefusedError,
  MemoryUnavailableError,
} from "../../memory/types";
import * as O from "../org";

const r = O.tagOp("Memory");
const P = "/people/:personId";
const M = `${P}/memories`;
const S = `${P}/memory-sources`;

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

const toMemory = (row: MemRow) => ({
  id: row.id,
  content: row.content,
  provenance: row.provenance,
  sourceId: row.sourceId ?? null,
  enabled: Boolean(row.enabled),
  reviewState: row.reviewState,
  formedBy: row.formedBy,
  formedByBotId: row.formedByAgentId ?? null,
  sourceApp: row.sourceApp ?? null,
  sourceRef: row.sourceRef ?? null,
  sourceLink: row.sourceLink ?? null,
  observedAt: O.toIsoString(row.observedAt),
  scope:
    row.scope ?? (row.formedBy === "person" ? "user_global" : "bot_private"),
  kind: row.kind ?? "semantic",
  pinned: Boolean(row.pinned),
  supersededBy: row.supersededBy ?? null,
  isActive: row.isActive ?? true,
  createdAt: O.toIsoString(row.createdAt) ?? O.EPOCH_ISO,
  updatedAt: O.toIsoString(row.updatedAt) ?? O.EPOCH_ISO,
});

const toSource = (row: SrcRow) => ({
  id: row.id,
  botId: row.agentId,
  toolRef: row.toolRef,
  title: row.title,
  args: row.args ?? {},
  enabled: Boolean(row.enabled),
  syncStatus: row.syncStatus,
  syncError: row.syncError ?? null,
  lastSyncAt: O.toIsoString(row.lastSyncAt),
  nextSyncAt: O.toIsoString(row.nextSyncAt) ?? O.EPOCH_ISO,
  createdAt: O.toIsoString(row.createdAt) ?? O.EPOCH_ISO,
  updatedAt: O.toIsoString(row.updatedAt) ?? O.EPOCH_ISO,
});

const mapErr = (c: O.OrgContext, err: unknown) =>
  err instanceof MemoryNotFoundError
    ? O.problem(c, 404, err.message)
    : err instanceof MemoryRefusedError ||
        O.isNamedError(err, "PluginRefusedError")
      ? O.problem(c, 400, err.message)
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
    O.problem(c, 404, "This memory could not be found.", "memory_not_found");
  const noSrc = (c: O.OrgContext) =>
    O.problem(
      c,
      404,
      "This memory source could not be found.",
      "memory_source_not_found",
    );
  const runOr = <R1, R2>(
    c: O.OrgContext,
    missing: (ctx: O.OrgContext) => R1,
    fn: (m: NonNullable<typeof mem>) => Promise<R2>,
  ) => (mem ? run(c, fn) : missing(c));
  const self = O.selfOnlyMw;

  return O.orgFactory
    .createApp()
    .get(M, r("listMemories"), self, (c) =>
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
    .post(M, r("createMemory", 201), self, (c) =>
      run(c, async (m) => {
        const body = (await O.readJsonBody(c)) ?? {};
        return c.json(
          toMemory(await m.store.create(c.var.actor.id, body)),
          201,
        );
      }),
    )
    .patch(`${M}/:memoryId`, r("updateMemory"), self, (c) =>
      runOr(c, noMem, async (m) => {
        const body = (await O.readJsonBody(c)) ?? {};
        const row = await m.store.update(
          c.var.actor.id,
          c.req.param("memoryId"),
          body,
        );
        return c.json(toMemory(row), 200);
      }),
    )
    .delete(`${M}/:memoryId`, r("deleteMemory", 204), self, (c) =>
      runOr(c, noMem, async (m) => {
        await m.store.remove(c.var.actor.id, c.req.param("memoryId"));
        return c.body(null, 204);
      }),
    )
    .get(S, r("listMemorySources"), self, (c) =>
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
    .post(S, r("createMemorySource", 201), self, (c) =>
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
          const payload = {
            ...rest,
            ...(botId !== undefined ? { agentId: botId } : {}),
          };
          const created = await m.ingestion.createSource(
            c.var.actor.id,
            payload,
          );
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
    .patch(`${S}/:memorySourceId`, r("updateMemorySource"), self, (c) =>
      runOr(c, noSrc, async (m) => {
        const body = await O.readJsonObject(c);
        if (!body || typeof body.enabled !== "boolean")
          return O.problem(c, 400, "Choose whether this source is enabled.");
        const row = await m.store.setSourceEnabled(
          c.var.actor.id,
          c.req.param("memorySourceId"),
          body.enabled,
        );
        return c.json(toSource(row), 200);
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
    .post(`${S}/:memorySourceId/sync`, r("syncMemorySource"), self, (c) =>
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
    .get("/bots/:botId/memory-source-tools", r("listMemorySourceTools"), (c) =>
      runOr(
        c,
        (x) => x.json({ tools: [], nextCursor: null }, 200),
        async (m) => {
          const raw = await m.ingestion.availableSources(
            c.var.actor.id,
            c.req.param("botId"),
          );
          const tools = raw.map((t) => ({
            ref: String(t.ref ?? ""),
            title: String(t.title ?? ""),
            description: String(t.description ?? ""),
            inputSchema:
              t.inputSchema && typeof t.inputSchema === "object"
                ? t.inputSchema
                : {},
          }));
          return c.json({ tools, nextCursor: null }, 200);
        },
      ),
    );
}

export type MemoryRoutes = ReturnType<typeof createMemoryRoutes>;
