import { z } from "zod";

/** Canonical Zod 4 wire schemas for Memory, Memory Sources & Source Tools. */

export const memorySchema = z.object({
  id: z.string(),
  content: z.string(),
  provenance: z.string(),
  sourceId: z.string().nullable(),
  enabled: z.boolean(),
  reviewState: z.enum(["unreviewed", "confirmed", "edited"]),
  formedBy: z.enum(["person", "import", "bot", "intelligence"]),
  formedByBotId: z.string().nullable(),
  sourceApp: z.string().nullable(),
  sourceRef: z.string().nullable(),
  sourceLink: z.string().nullable(),
  observedAt: z.string().nullable(),
  scope: z.enum(["user_global", "bot_private"]),
  kind: z.enum(["semantic", "procedural", "episodic"]),
  pinned: z.boolean(),
  supersededBy: z.string().nullable(),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ListMemoriesResponse = z.object({
  memories: z.array(memorySchema),
  nextCursor: z.string().nullable(),
});

export const CreateMemoryResponse = memorySchema;
export const UpdateMemoryResponse = memorySchema;

export const memorySourceSchema = z.object({
  id: z.string(),
  botId: z.string(),
  toolRef: z.string(),
  title: z.string(),
  args: z.record(z.string(), z.unknown()),
  enabled: z.boolean(),
  syncStatus: z.string(),
  syncError: z.string().nullable(),
  lastSyncAt: z.string().nullable(),
  nextSyncAt: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ListMemorySourcesResponse = z.object({
  sources: z.array(memorySourceSchema),
  nextCursor: z.string().nullable(),
});

export const UpdateMemorySourceResponse = memorySourceSchema;

export const SyncMemorySourceResponse = z.object({
  imported: z.number(),
  source: memorySourceSchema,
});

export const CreateMemorySourceResponse = SyncMemorySourceResponse;

export const ListMemorySourceToolsResponse = z.object({
  tools: z.array(
    z.object({
      ref: z.string(),
      title: z.string(),
      description: z.string(),
      inputSchema: z.record(z.string(), z.unknown()),
    }),
  ),
  nextCursor: z.string().nullable(),
});
