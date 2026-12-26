import { type QueryClient, queryOptions } from "@tanstack/react-query";
import {
  createMemory as createMemoryOperation,
  createMemorySource,
  deleteMemory as deleteMemoryOperation,
  deleteMemorySource,
  listMemories,
  listMemorySources,
  listMemorySourceTools,
  syncMemorySource,
  updateMemory as updateMemoryOperation,
  updateMemorySource,
} from "@/lib/api/domains/memory";
import { allPages, invMut, once } from "@/lib/api/every-page";
import type {
  MemorySource as ApiMemorySource,
  MemorySourceTool as ApiMemorySourceTool,
  CreateMemoryRequest,
  CreateMemorySourceRequest,
  Memory,
  UpdateMemoryRequest,
} from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";

/** Memory is always the signed-in person's own: the API addresses them as `me`. */
const ME = "me";

export type MemoryScope = "user_global" | "bot_private";
export type MemoryKind = "semantic" | "procedural" | "episodic";

/**
 * One fact the person's Bots remember about them, as the API answers it. `formedBy` says who formed
 * it; `intelligence` is one held by CopilotKit Intelligence for this person, formed outside OpenBot.
 */
export type MemoryRecord = Memory;
/** One app action a Bot reads facts in from: the API's `MemorySource`, with the Bot as `botId`. */
export type MemorySource = ApiMemorySource;
/** One of a Bot's read actions it could read facts in from. */
export type MemorySourceTool = ApiMemorySourceTool;

export const memoryKeys = {
  all: ["memory"] as const,
  sources: ["memory", "sources"] as const,
  available: (id: string) => ["memory", "available", id] as const,
};

/** Every memory the person's Bots hold about them, read to the end of the list. */
export const memoriesQueryOptions = () =>
  queryOptions({
    queryKey: memoryKeys.all,
    queryFn: ({ signal }): Promise<MemoryRecord[]> =>
      allPages("memories", (p) =>
        listMemories(organizationId(), ME, p, {
          signal,
          fallback: "Could not load memory",
        }),
      ),
  });

/** Every source the person's Bots read facts in from. */
export const memorySourcesQueryOptions = () =>
  queryOptions({
    queryKey: memoryKeys.sources,
    queryFn: ({ signal }): Promise<MemorySource[]> =>
      allPages("sources", (p) =>
        listMemorySources(organizationId(), ME, p, {
          signal,
          fallback: "Could not load memory sources",
        }),
      ),
    refetchInterval: 15_000,
  });

/** The read actions one Bot could read facts in from. */
export const availableMemorySourcesQueryOptions = (botId: string) =>
  queryOptions({
    queryKey: memoryKeys.available(botId),
    enabled: !!botId,
    queryFn: ({ signal }): Promise<MemorySourceTool[]> =>
      allPages("tools", (p) =>
        listMemorySourceTools(organizationId(), botId, p, {
          signal,
          fallback: "Could not load connected app actions",
        }),
      ),
  });

export type CreateMemoryInput = Pick<
  CreateMemoryRequest,
  "content" | "kind" | "pinned" | "scope"
>;

export const createMemory = (input: string | CreateMemoryInput) =>
  createMemoryOperation(
    organizationId(),
    ME,
    typeof input === "string" ? { content: input } : input,
    once(),
    { fallback: "Could not remember this fact" },
  );

export type MemoryChange = Pick<
  UpdateMemoryRequest,
  "content" | "enabled" | "reviewState" | "scope" | "kind" | "pinned"
>;

export const updateMemory = (id: string, input: MemoryChange) =>
  updateMemoryOperation(organizationId(), ME, id, input, once(), {
    fallback: "Could not update memory",
  });

export const deleteMemory = (id: string) =>
  deleteMemoryOperation(organizationId(), ME, id, once(), {
    fallback: "Could not forget this memory",
  });

/** Start reading one of a Bot's connected apps' actions as a memory source, and read it once now. */
export const addMemorySource = (input: CreateMemorySourceRequest) =>
  createMemorySource(organizationId(), ME, input, once(), {
    fallback: "Could not add this source",
  });

const SOURCE_FALLBACK = "Could not change this source";

/** Sync, remove, turn on or turn off one memory source. */
export async function memorySourceAction(
  id: string,
  action: "sync" | "remove" | "enable" | "disable",
): Promise<void> {
  const headers = once();
  const options = { fallback: SOURCE_FALLBACK };
  if (action === "sync")
    await syncMemorySource(organizationId(), ME, id, headers, options);
  else if (action === "remove")
    await deleteMemorySource(organizationId(), ME, id, headers, options);
  else
    await updateMemorySource(
      organizationId(),
      ME,
      id,
      { enabled: action === "enable" },
      headers,
      options,
    );
}

export const createMemoryMutationOptions = (qc: QueryClient) =>
  invMut(qc, [memoryKeys.all], createMemory, "settled");
export const updateMemoryMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [memoryKeys.all],
    ({ id, input }: { id: string; input: MemoryChange }) =>
      updateMemory(id, input),
    "settled",
  );
export const deleteMemoryMutationOptions = (qc: QueryClient) =>
  invMut(qc, [memoryKeys.all], deleteMemory, "settled");

/** Opt a Bot in to reading one of its connected apps' actions as a memory source. */
export const addMemorySourceMutationOptions = (qc: QueryClient) =>
  invMut(qc, [memoryKeys.all], addMemorySource);

/** Sync, remove, enable or disable one memory source. */
export const memorySourceActionMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [memoryKeys.all],
    ({
      sourceId,
      name,
    }: {
      sourceId: string;
      name: "sync" | "remove" | "enable" | "disable";
    }) => memorySourceAction(sourceId, name),
  );
