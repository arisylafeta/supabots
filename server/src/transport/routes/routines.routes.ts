import type { z } from "zod";
import {
  classifyRoutineError,
  parseCreateRoutineBody,
  type RefusalRoute,
  startRoutineManualRunOp,
} from "../../routines/ops";
import type { RoutineStore, RoutineSummary } from "../../routines/store";
import type { TransportDeps } from "../deps";
import * as O from "../org";
import * as S from "../schemas";

const route1 = O.tagOp("Routines");

const CRON_SHAPE = /^\S+(\s+\S+){4}$/;

type RoutineSummaryLike = Omit<
  RoutineSummary,
  "channelName" | "channelTitle" | "channelDeleted" | "lastRun"
> &
  Partial<RoutineSummary>;

const mapSummary = (r: RoutineSummaryLike) => ({
  id: r.id,
  botId: r.agentId,
  schedule: r.schedule,
  cron: CRON_SHAPE.test(r.schedule) ? r.schedule : "",
  timezone: r.timezone,
  instruction: r.instruction,
  title: r.title ?? null,
  conversation: {
    id: r.channelId,
    name: r.channelName ?? null,
    title: r.channelTitle ?? null,
    gone: Boolean(r.channelDeleted),
  },
  enabled: Boolean(r.enabled),
  nextRunAt: r.nextRunAt.toISOString(),
  lastRun: r.lastRun
    ? {
        status: r.lastRun.status ?? null,
        at: r.lastRun.finishedAt?.toISOString() ?? null,
      }
    : null,
  goalId: r.goalId ?? null,
  createdAt: O.EPOCH_ISO,
});

/** Org-scoped Routines routes (8 chained routes). */
export function createRoutinesRoutes(deps: TransportDeps) {
  const { routineStore: store, routineRunner: runner, auditStore } = deps;

  const withStore = async <R>(
    c: O.OrgContext,
    route: RefusalRoute,
    fn: (s: RoutineStore) => Promise<R>,
  ) => {
    if (!store)
      return O.notAvailable(c, "Routines aren't available on this deployment.");
    try {
      return await fn(store);
    } catch (error) {
      const m = classifyRoutineError(error, route);
      if (m) return O.problem(c, m.status, m.message);
      throw error;
    }
  };

  const withId = <R>(
    c: O.OrgContext,
    route: RefusalRoute,
    fn: (s: RoutineStore, id: string) => Promise<R>,
  ) =>
    withStore(c, route, async (s) => {
      const id = c.req.param("routineId") ?? "";
      return id.trim()
        ? fn(s, id)
        : O.badRequest(c, "A routine id is required.");
    });

  const toggle = (c: O.OrgContext, enabled: boolean) =>
    withId(c, "enable", async (s, id) => {
      await s.setEnabled(c.var.actor.id, id, enabled);
      return c.json({ enabled }, 200);
    });

  return O.orgFactory
    .createApp()
    .get(
      "/routines",
      route1.list("listRoutines", "routines", S.routineSchema),
      async (c) =>
        O.page(
          c,
          "routines",
          store ? (await store.listFor(c.var.actor.id)).map(mapSummary) : [],
        ),
    )
    .post(
      "/routines",
      route1(
        "createRoutine",
        201,
        S.createRoutineInputSchema,
        S.routineResponseSchema,
      ),
      (c) =>
        withStore(c, "create", async (s) => {
          const parsed = parseCreateRoutineBody(await O.readJsonObject(c), {
            bot: "botId",
            channel: "conversationId",
          });
          if (!parsed.ok) return O.badRequest(c, parsed.error);
          const v = parsed.value;
          const created = await s.create({ ownerUserId: c.var.actor.id, ...v });
          const summary = await s.listFor(c.var.actor.id).then(
            (rows) => rows.find((row) => row.id === created.id),
            () => undefined,
          );
          const routine = summary
            ? mapSummary(summary)
            : {
                ...mapSummary({
                  id: created.id,
                  agentId: v.agentId,
                  schedule: v.cron,
                  timezone: v.timezone ?? "UTC",
                  instruction: v.instruction,
                  title: v.title ?? null,
                  channelId: v.channelId,
                  enabled: true,
                  nextRunAt: new Date(0),
                  goalId: v.goalId ?? null,
                }),
                cron: v.cron,
              };
          return c.json({ routine }, 201);
        }),
    )
    .patch(
      "/routines/:routineId",
      route1(
        "updateRoutine",
        S.updateRoutineInputSchema,
        S.routineResponseSchema,
      ),
      (c) =>
        O.notAvailable(
          c,
          "Changing a routine here isn't available yet. Ask its Bot to change it.",
          "routine_update_unavailable",
        ),
    )
    .delete("/routines/:routineId", route1("deleteRoutine", 204), (c) =>
      withId(c, "delete", async (s, id) => {
        await s.remove(c.var.actor.id, id);
        return c.body(null, 204);
      }),
    )
    .post(
      "/routines/:routineId/pause",
      route1("pauseRoutine", S.enabledSchema),
      (c) => toggle(c, false),
    )
    .post(
      "/routines/:routineId/resume",
      route1("resumeRoutine", S.enabledSchema),
      (c) => toggle(c, true),
    )
    .post(
      "/routines/:routineId/run",
      route1("runRoutine", { status: 202, res: S.runRoutineResSchema }),
      (c) =>
        !store || !runner
          ? O.notAvailable(c, "Run now isn't available on this deployment.")
          : withStore(c, "run", async (s) =>
              c.json(
                await startRoutineManualRunOp(
                  s,
                  runner,
                  c.var.actor.id,
                  c.req.param("routineId") ?? "",
                  auditStore,
                ),
                202,
              ),
            ),
    )
    .get(
      "/routines/:routineId/runs",
      route1.list("listRoutineRuns", "runs", S.routineRunSchema),
      (c) =>
        !store
          ? O.page(c, "runs", [] as z.infer<typeof S.routineRunSchema>[])
          : withStore(c, "runs", async (s) =>
              O.page(
                c,
                "runs",
                (
                  await s.listRuns(
                    c.var.actor.id,
                    c.req.param("routineId") ?? "",
                  )
                ).map((run) => ({
                  id: run.id,
                  status: run.status ?? "running",
                  startedAt: O.toIsoString(run.startedAt) ?? O.EPOCH_ISO,
                  finishedAt: O.toIsoString(run.finishedAt),
                  error: run.error ?? null,
                  source: run.source ?? "schedule",
                })),
              ),
            ),
    );
}

export type RoutinesRoutes = ReturnType<typeof createRoutinesRoutes>;
