import { randomUUID } from "node:crypto";
import type { AuthenticatedActor } from "../../auth/types";
import {
  type Responsibility,
  ResponsibilityNotFoundError,
  ResponsibilityRefusedError,
  type ResponsibilityStore,
} from "../../responsibilities/types";
import * as O from "../org";
import * as S from "../schemas";

const route = O.tagOp("Goals");
const G = "/goals/:goalId";
const GOAL_FIELDS = [
  "title",
  "instruction",
  "successCriteria",
  "subscriptions",
  "recurring",
  "endsWhenMet",
] as const;

const toGoal = (row: Responsibility) => {
  const { agentId, channelId, ownerUserId: _o, ...rest } = row;
  return {
    ...rest,
    botId: agentId,
    conversationId: channelId,
    createdAt: O.toIsoString(row.createdAt) ?? O.EPOCH_ISO,
    updatedAt: O.toIsoString(row.updatedAt) ?? O.EPOCH_ISO,
    completedAt: O.toIsoString(row.completedAt),
  };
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
    ? O.notFound(c, err.message)
    : err instanceof ResponsibilityRefusedError
      ? O.badRequest(c, err.message)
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
  const run = O.svcRunner(
    resp,
    "Goals aren't available on this deployment.",
    mapGoalError,
  );
  const replyGoal = async (
    c: O.OrgContext,
    row: Responsibility,
    status: 200 | 201,
  ) =>
    c.json(
      {
        goal: toGoal(row),
        ...sharedAppsSpread(
          await deps.afterExposure?.(c.var.actor, row.agentId),
        ),
      },
      status,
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
    .get("/goals", route.list("listGoals", "goals", S.goalSchema), (c) =>
      !resp
        ? O.page(c, "goals", [] as ReturnType<typeof toGoal>[])
        : run(c, async (r) =>
            O.page(
              c,
              "goals",
              (await r.store.list(c.var.actor.id)).map(toGoal),
            ),
          ),
    )
    .post(
      "/goals",
      route("createGoal", 201, S.createGoalInputSchema, S.goalResponseSchema),
      (c) =>
        run(c, async (r) =>
          replyGoal(
            c,
            await r.store.create(
              c.var.actor.id,
              O.pickFields(
                await O.readJsonObject(c),
                ["botId", "conversationId", ...GOAL_FIELDS],
                { botId: "agentId", conversationId: "channelId" },
              ),
            ),
            201,
          ),
        ),
    )
    .patch(
      G,
      route("updateGoal", S.updateGoalInputSchema, S.goalResponseSchema),
      (c) =>
        run(c, async (r) =>
          replyGoal(
            c,
            await r.store.update(
              c.var.actor.id,
              c.req.param("goalId"),
              O.pickFields(await O.readJsonObject(c), GOAL_FIELDS),
            ),
            200,
          ),
        ),
    )
    .delete(G, route("deleteGoal", 204), (c) =>
      run(c, async (r) => {
        await r.store.delete(c.var.actor.id, c.req.param("goalId"));
        return c.body(null, 204);
      }),
    )
    .post(`${G}/pause`, route("pauseGoal", S.goalResponseSchema), (c) =>
      transition(c, "paused"),
    )
    .post(`${G}/resume`, route("resumeGoal", S.goalResponseSchema), (c) =>
      transition(c, "active"),
    )
    .post(`${G}/complete`, route("completeGoal", S.goalResponseSchema), (c) =>
      transition(c, "completed"),
    )
    .post(
      `${G}/run`,
      route("runGoal", { status: 202, res: S.runGoalResSchema }),
      (c) =>
        run(c, async (r) => {
          const id = c.req.param("goalId");
          const goal = await r.store.get(c.var.actor.id, id);
          if (goal.status !== "active")
            return O.badRequest(
              c,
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
              runIds: Array.isArray(ev.runIds) ? (ev.runIds as string[]) : [],
            },
            202,
          );
        }),
    )
    .get(
      `${G}/runs`,
      route.list("listGoalRuns", "runs", S.goalRunSchema),
      (c) =>
        !resp
          ? O.page(c, "runs", [] as ReturnType<typeof toGoalRun>[])
          : run(c, async (r) =>
              O.page(
                c,
                "runs",
                (
                  await r.store.listRuns(c.var.actor.id, c.req.param("goalId"))
                ).map(toGoalRun),
              ),
            ),
    );
}

export type GoalsRoutes = ReturnType<typeof createGoalsRoutes>;
