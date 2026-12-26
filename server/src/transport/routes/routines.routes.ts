import type { AuditStore } from "../../audit/sink";
import {
  classifyRoutineError,
  parseCreateRoutineBody,
  type RefusalRoute,
  startRoutineManualRunOp,
} from "../../routines/ops";
import type { RoutineRunner } from "../../routines/runner";
import type { RoutineStore, RoutineSummary } from "../../routines/store";
import * as O from "../org";

const route1 = O.tagOp("Routines");

const CRON_SHAPE = /^\S+(\s+\S+){4}$/;

const mapSummary = (r: RoutineSummary) => ({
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

function mapErr(c: O.OrgContext, error: unknown, route: RefusalRoute) {
  const m = classifyRoutineError(error, route);
  if (m) return O.problem(c, m.status, m.message);
  throw error;
}

export interface RoutinesRouteDeps {
  routineStore?: RoutineStore;
  routineRunner?: RoutineRunner;
  auditStore?: AuditStore;
}

/** Org-scoped Routines routes (8 chained routes). */
export function createRoutinesRoutes(deps: RoutinesRouteDeps) {
  const { routineStore: store, routineRunner: runner, auditStore } = deps;
  const unavail = (c: O.OrgContext) =>
    O.notAvailable(c, "Routines aren't available on this deployment.");

  const withStore = async <R>(
    c: O.OrgContext,
    route: RefusalRoute,
    fn: (s: RoutineStore) => Promise<R>,
  ) => {
    if (!store) return unavail(c);
    try {
      return await fn(store);
    } catch (error) {
      return mapErr(c, error, route);
    }
  };

  const toggle = (c: O.OrgContext, enabled: boolean) =>
    withStore(c, "enable", async (s) => {
      const id = c.req.param("routineId") ?? "";
      if (!id.trim()) return O.problem(c, 400, "A routine id is required.");
      await s.setEnabled(c.var.actor.id, id, enabled);
      return c.json({ enabled }, 200);
    });

  return O.orgFactory
    .createApp()
    .get("/routines", route1("listRoutines"), async (c) => {
      if (!store) return c.json({ routines: [], nextCursor: null }, 200);
      return c.json(
        {
          routines: (await store.listFor(c.var.actor.id)).map(mapSummary),
          nextCursor: null,
        },
        200,
      );
    })
    .post("/routines", route1("createRoutine", 201), (c) =>
      withStore(c, "create", async (s) => {
        const parsed = parseCreateRoutineBody(await O.readJsonObject(c), {
          bot: "botId",
          channel: "conversationId",
        });
        if (!parsed.ok) return O.problem(c, 400, parsed.error);
        const v = parsed.value;
        const created = await s.create({ ownerUserId: c.var.actor.id, ...v });
        const summary = await s.listFor(c.var.actor.id).then(
          (rows) => rows.find((row) => row.id === created.id),
          () => undefined,
        );
        return c.json(
          {
            routine: summary
              ? mapSummary(summary)
              : {
                  id: created.id,
                  botId: v.agentId,
                  schedule: v.cron,
                  cron: v.cron,
                  timezone: v.timezone ?? "UTC",
                  instruction: v.instruction,
                  title: v.title ?? null,
                  conversation: {
                    id: v.channelId,
                    name: null,
                    title: null,
                    gone: false,
                  },
                  enabled: true,
                  nextRunAt: O.EPOCH_ISO,
                  lastRun: null,
                  goalId: v.goalId ?? null,
                  createdAt: O.EPOCH_ISO,
                },
          },
          201,
        );
      }),
    )
    .patch("/routines/:routineId", route1("updateRoutine"), (c) =>
      O.notAvailable(
        c,
        "Changing a routine here isn't available yet. Ask its Bot to change it.",
        "routine_update_unavailable",
      ),
    )
    .delete("/routines/:routineId", route1("deleteRoutine", 204), (c) =>
      withStore(c, "delete", async (s) => {
        const id = c.req.param("routineId") ?? "";
        if (!id.trim()) return O.problem(c, 400, "A routine id is required.");
        await s.remove(c.var.actor.id, id);
        return c.body(null, 204);
      }),
    )
    .post("/routines/:routineId/pause", route1("pauseRoutine"), (c) =>
      toggle(c, false),
    )
    .post("/routines/:routineId/resume", route1("resumeRoutine"), (c) =>
      toggle(c, true),
    )
    .post("/routines/:routineId/run", route1("runRoutine", 202), (c) =>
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
    .get("/routines/:routineId/runs", route1("listRoutineRuns"), (c) =>
      !store
        ? c.json({ runs: [], nextCursor: null }, 200)
        : withStore(c, "runs", async (s) => {
            const runs = await s.listRuns(
              c.var.actor.id,
              c.req.param("routineId") ?? "",
            );
            return c.json(
              {
                runs: runs.map((run) => ({
                  id: run.id,
                  status: run.status ?? "running",
                  startedAt: O.toIsoString(run.startedAt) ?? O.EPOCH_ISO,
                  finishedAt: O.toIsoString(run.finishedAt),
                  error: run.error ?? null,
                  source: run.source ?? "schedule",
                })),
                nextCursor: null,
              },
              200,
            );
          }),
    );
}

export type RoutinesRoutes = ReturnType<typeof createRoutinesRoutes>;
