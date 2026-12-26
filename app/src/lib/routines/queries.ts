import { queryOptions } from "@tanstack/react-query";
import { listRoutineRuns, listRoutines } from "@/lib/api/domains/work";
import { allPages, everyPage as paginate } from "@/lib/api/every-page";
import type { Routine, RoutineRun } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";

/** One standing instruction, as the Routines page sees it (`schedule` is opaque display text). */
export type RoutineRecord = Routine;
export type RoutinesPage = { routines: RoutineRecord[] };
export const ROUTINES_REFETCH_MS = 10_000;

export const routineKeys = {
  all: ["routines"] as const,
  list: () => ["routines", "list"] as const,
  runs: (id: string) => ["routines", id, "runs"] as const,
};

/** One firing of a routine, scheduled or Run now. */
export type RoutineRunRecord = RoutineRun;

/** Reads every page of a `{ items, nextCursor }` paginated endpoint. */
export const everyPage = <T>(
  read: (params: {
    limit: number;
    cursor?: string;
  }) => Promise<{ items: T[]; nextCursor: string | null }>,
): Promise<T[]> =>
  paginate((cursor) => read({ limit: 100, ...(cursor ? { cursor } : {}) }));

export const routineRunsQueryOptions = (id: string) =>
  queryOptions({
    queryKey: routineKeys.runs(id),
    queryFn: ({ signal }): Promise<RoutineRunRecord[]> =>
      allPages("runs", (p) =>
        listRoutineRuns(organizationId(), id, p, {
          signal,
          fallback: "This routine's runs could not be loaded.",
        }),
      ),
    refetchInterval: 5_000,
  });

/** The signed-in person's own routines, newest first. */
export const routinesQueryOptions = () =>
  queryOptions({
    queryKey: routineKeys.list(),
    queryFn: async ({ signal }): Promise<RoutinesPage> => ({
      routines: await allPages("routines", (p) =>
        listRoutines(organizationId(), p, {
          signal,
          fallback: "Your routines could not be loaded.",
        }),
      ),
    }),
    refetchInterval: ROUTINES_REFETCH_MS,
  });
