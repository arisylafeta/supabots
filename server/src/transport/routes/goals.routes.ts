import { randomUUID } from "node:crypto";
import type { AuthenticatedActor } from "../../auth/types";
import {
  ResponsibilityNotFoundError,
  ResponsibilityRefusedError,
  type ResponsibilityStore,
} from "../../responsibilities/types";
import * as O from "../org";

const route = O.tagOp("Goals");
const GOAL_FIELDS = [
  "title",
  "instruction",
  "successCriteria",
  "subscriptions",
  "recurring",
  "endsWhenMet",
] as const;

function pickFields(
  body: Record<string, unknown> | null,
  keys: readonly string[],
  rename: Record<string, string> = {},
) {
  const out: Record<string, unknown> = {};
  if (body)
    for (const k of keys)
      if (body[k] !== undefined) out[rename[k] ?? k] = body[k];
  return out;
}

const toGoal = (row: object) => {
  const {
    agentId,
    channelId,
    ownerUserId: _o,
    ...rest
  } = row as Record<string, unknown>;
  return { ...rest, botId: agentId, conversationId: channelId };
};

function toGoalRun(row: object) {
  const r = row as Record<string, unknown>;
  const w = r.waiting as Record<string, unknown> | null | undefined;
  return {
    id: String(r.id),
    status: String(r.status),
    replyText: (r.replyText as string | null | undefined) ?? null,
    error: (r.error as string | null | undefined) ?? null,
    waiting: w
      ? {
          kind: String(w.kind),
          ...(typeof w.requestId === "string"
            ? { requestId: w.requestId }
            : {}),
        }
      : null,
    startedAt: O.toIsoString(r.startedAt),
    finishedAt: O.toIsoString(r.finishedAt),
    createdAt: O.toIsoString(r.createdAt) ?? O.EPOCH_ISO,
  };
}

export const sharedAppsSpread = (raw: unknown): Record<string, unknown> =>
  raw &&
  typeof raw === "object" &&
  Array.isArray((raw as Record<string, unknown>).approved) &&
  Array.isArray((raw as Record<string, unknown>).needsApproval)
    ? { sharedApps: raw }
    : {};

export const mapGoalError = (c: O.OrgContext, err: unknown) =>
  err instanceof ResponsibilityNotFoundError
    ? O.problem(c, 404, err.message)
    : err instanceof ResponsibilityRefusedError
      ? O.problem(c, 400, err.message)
      : O.problem(c, 503, "Goals are unavailable. Try again.");

export interface GoalsRouteDeps {
  coworker?: {
    responsibilities?: {
      store: ResponsibilityStore;
      engine: {
        ingest(input: {
          ownerUserId: string;
          responsibilityId: string;
          source: "manual";
          externalId: string;
          type: string;
          payload: Record<string, unknown>;
        }): Promise<{
          eventId: unknown;
          duplicate?: unknown;
          runIds?: unknown;
        }>;
      };
    };
  };
  afterExposure?: (
    actor: AuthenticatedActor,
    botId: string,
  ) => Promise<unknown>;
}

/** Org-scoped Goals (Responsibilities) routes (9 chained routes). */
export function createGoalsRoutes(deps: GoalsRouteDeps) {
  const resp = deps.coworker?.responsibilities;
  const afterExposure = deps.afterExposure;
  const run = O.svcRunner(
    resp,
    "Goals aren't available on this deployment.",
    mapGoalError,
  );
  const transition = (
    c: O.OrgContext,
    status: "paused" | "active" | "completed",
  ) =>
    run(c, async (r) =>
      c.json(
        {
          goal: toGoal(
            await r.store.transition(
              c.var.actor.id,
              c.req.param("goalId") ?? "",
              status,
            ),
          ),
        },
        200,
      ),
    );

  return O.orgFactory
    .createApp()
    .get("/goals", route("listGoals"), (c) =>
      !resp
        ? c.json({ goals: [], nextCursor: null }, 200)
        : run(c, async (r) =>
            c.json(
              {
                goals: (await r.store.list(c.var.actor.id)).map(toGoal),
                nextCursor: null,
              },
              200,
            ),
          ),
    )
    .post("/goals", route("createGoal", 201), (c) =>
      run(c, async (r) => {
        const created = await r.store.create(
          c.var.actor.id,
          pickFields(
            await O.readJsonObject(c),
            ["botId", "conversationId", ...GOAL_FIELDS],
            { botId: "agentId", conversationId: "channelId" },
          ),
        );
        const sharedApps = await afterExposure?.(c.var.actor, created.agentId);
        return c.json(
          { goal: toGoal(created), ...sharedAppsSpread(sharedApps) },
          201,
        );
      }),
    )
    .patch("/goals/:goalId", route("updateGoal"), (c) =>
      run(c, async (r) => {
        const updated = await r.store.update(
          c.var.actor.id,
          c.req.param("goalId"),
          pickFields(await O.readJsonObject(c), GOAL_FIELDS),
        );
        const sharedApps = await afterExposure?.(c.var.actor, updated.agentId);
        return c.json(
          { goal: toGoal(updated), ...sharedAppsSpread(sharedApps) },
          200,
        );
      }),
    )
    .delete("/goals/:goalId", route("deleteGoal", 204), (c) =>
      run(c, async (r) => {
        await r.store.delete(c.var.actor.id, c.req.param("goalId"));
        return c.body(null, 204);
      }),
    )
    .post("/goals/:goalId/pause", route("pauseGoal"), (c) =>
      transition(c, "paused"),
    )
    .post("/goals/:goalId/resume", route("resumeGoal"), (c) =>
      transition(c, "active"),
    )
    .post("/goals/:goalId/complete", route("completeGoal"), (c) =>
      transition(c, "completed"),
    )
    .post("/goals/:goalId/run", route("runGoal", 202), (c) =>
      run(c, async (r) => {
        const id = c.req.param("goalId");
        const goal = await r.store.get(c.var.actor.id, id);
        if (goal.status !== "active")
          return O.problem(
            c,
            400,
            `This goal is ${goal.status}. Resume it before running it.`,
          );
        const ev = await r.engine.ingest({
          ownerUserId: c.var.actor.id,
          responsibilityId: id,
          source: "manual",
          externalId: randomUUID(),
          type: "requested",
          payload: {},
        });
        return c.json(
          {
            eventId: String(ev.eventId),
            duplicate: Boolean(ev.duplicate),
            runIds: Array.isArray(ev.runIds) ? ev.runIds : [],
          },
          202,
        );
      }),
    )
    .get("/goals/:goalId/runs", route("listGoalRuns"), (c) =>
      !resp
        ? c.json({ runs: [], nextCursor: null }, 200)
        : run(c, async (r) =>
            c.json(
              {
                runs: (
                  await r.store.listRuns(c.var.actor.id, c.req.param("goalId"))
                ).map(toGoalRun),
                nextCursor: null,
              },
              200,
            ),
          ),
    );
}

export type GoalsRoutes = ReturnType<typeof createGoalsRoutes>;
