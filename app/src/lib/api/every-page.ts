import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import { idempotencyKey } from "./request";

/**
 * Every item of a list the API pages, read page after page until `nextCursor` is null
 * (or a cursor repeats, preventing infinite loops).
 */
export async function everyPage<T>(
  read: (cursor: string | undefined) => Promise<{
    items: T[];
    nextCursor: string | null;
  }>,
): Promise<T[]> {
  const items: T[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await read(cursor);
    items.push(...page.items);
    if (cursor) seen.add(cursor);
    cursor = page.nextCursor ?? undefined;
  } while (cursor && !seen.has(cursor));
  return items;
}

/** Reads every page of a standard `{ [key]: T[], nextCursor: string | null }` endpoint. */
export function allPages<K extends string, T>(
  key: K,
  read: (params: {
    limit: number;
    cursor?: string;
  }) => Promise<Record<K, T[]> & { nextCursor: string | null }>,
  limit = 100,
): Promise<T[]> {
  return everyPage(async (cursor) => {
    const page = await read({ limit, ...(cursor ? { cursor } : {}) });
    return { items: page[key], nextCursor: page.nextCursor };
  });
}

/** Fresh idempotency header for one write mutation. */
export const once = () => ({ "Idempotency-Key": idempotencyKey() });

/** Builds a TanStack `mutationOptions` that invalidates one or more query keys on success or settle. */
export function invMut<TVars = void, TData = unknown>(
  queryClient: QueryClient,
  keys: readonly (readonly unknown[])[],
  mutationFn: (variables: TVars) => Promise<TData>,
  mode: "success" | "settled" = "success",
) {
  const invalidate = () =>
    keys.length === 1
      ? queryClient.invalidateQueries({ queryKey: keys[0] })
      : Promise.all(
          keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
        );
  return mutationOptions({
    mutationFn,
    ...(mode === "settled"
      ? { onSettled: invalidate }
      : { onSuccess: invalidate }),
  });
}
