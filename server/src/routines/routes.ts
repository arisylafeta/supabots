import type { Context, MiddlewareHandler } from "hono";
import { Hono } from "hono";
import type { AuditStore } from "../audit";
import type { AppVariables } from "../auth/guards";
import {
  classifyRoutineError,
  parseCreateRoutineBody,
  type RefusalRoute,
  routineDto,
  startRoutineManualRunOp,
  SWEEP_SILENCE_MS,
  sweepDto,
} from "./ops";
import type { RoutineRunner } from "./runner";
import type { RoutineStore } from "./store";

export { SWEEP_SILENCE_MS };
export type { RoutineStore } from "./store";

function mapStoreError(
  c: Context,
  error: unknown,
  route: RefusalRoute,
): Response {
  const mapped = classifyRoutineError(error, route);
  if (mapped) return c.json({ error: mapped.message }, mapped.status);
  throw error;
}

export function createRoutineRoutes(
  routineStore: RoutineStore,
  requireUser: MiddlewareHandler<{ Variables: AppVariables }>,
  options: { runner?: RoutineRunner; auditStore?: AuditStore } = {},
) {
  const routes = new Hono<{ Variables: AppVariables }>();

  if (options.runner) {
    const runner = options.runner;
    routes.post("/:id/run", requireUser, async (c) => {
      try {
        return c.json(
          await startRoutineManualRunOp(
            routineStore,
            runner,
            c.var.actor.id,
            c.req.param("id"),
            options.auditStore,
          ),
          202,
        );
      } catch (error) {
        return mapStoreError(c, error, "run");
      }
    });
  }

  routes.get("/:id/runs", requireUser, async (c) => {
    try {
      const runs = await routineStore.listRuns(
        c.var.actor.id,
        c.req.param("id"),
      );
      return c.json({
        runs: runs.map((run) => ({
          id: run.id,
          status: run.status ?? "running",
          startedAt: run.startedAt.toISOString(),
          finishedAt: run.finishedAt?.toISOString() ?? null,
          error: run.error,
          source: run.source,
        })),
      });
    } catch (error) {
      return mapStoreError(c, error, "runs");
    }
  });

  routes.get("/", requireUser, async (c) => {
    const [routines, sweptAt] = await Promise.all([
      routineStore.listFor(c.var.actor.id),
      routineStore.lastSweptAt().catch(() => null),
    ]);
    return c.json({
      routines: routines.map(routineDto),
      sweep: sweepDto(sweptAt),
    });
  });

  routes.post("/", requireUser, async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const parsed = parseCreateRoutineBody(body, {
      bot: "agentId",
      channel: "channelId",
    });
    if (!parsed.ok) return c.json({ error: parsed.error }, 400);
    try {
      const routine = await routineStore.create({
        ownerUserId: c.var.actor.id,
        ...parsed.value,
      });
      const summary = await routineStore.listFor(c.var.actor.id).then(
        (rows) => rows.find((r) => r.id === routine.id),
        () => undefined,
      );
      return c.json(
        { routine: summary ? routineDto(summary) : { id: routine.id } },
        201,
      );
    } catch (error) {
      return mapStoreError(c, error, "create");
    }
  });

  routes.put("/:id/enabled", requireUser, async (c) => {
    const enabled = (
      (await c.req.json().catch(() => null)) as {
        enabled?: unknown;
      } | null
    )?.enabled;
    if (typeof enabled !== "boolean") {
      return c.json({ error: "enabled must be true or false." }, 400);
    }
    const id = c.req.param("id");
    if (!id.trim()) return c.json({ error: "A routine id is required." }, 400);
    try {
      await routineStore.setEnabled(c.var.actor.id, id, enabled);
      return c.json({ enabled });
    } catch (error) {
      return mapStoreError(c, error, "enable");
    }
  });

  routes.delete("/:id", requireUser, async (c) => {
    const id = c.req.param("id");
    if (!id.trim()) return c.json({ error: "A routine id is required." }, 400);
    try {
      await routineStore.remove(c.var.actor.id, id);
      return c.body(null, 204);
    } catch (error) {
      return mapStoreError(c, error, "delete");
    }
  });

  return routes;
}
