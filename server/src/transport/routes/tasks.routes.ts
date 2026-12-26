import * as O from "../org";
import * as S from "../schemas";

const route = O.tagOp("Tasks");

type RawTaskRow = {
  id: string;
  agentId: string;
  agent?: { id: string; name: string } | null;
  channelId: string;
  threadId?: string | null;
  title: string;
  why?: string | null;
  origin: "check_in" | "delegated";
  suggestionId?: string | null;
  sourceApp?: string | null;
  sourceLink?: string | null;
  originConversationId?: string | null;
  status: string;
  failure?: string | null;
  failedAt?: string | null;
  stoppedAt?: string | null;
  canTryAgain?: boolean;
  workingSince?: string | null;
  tryingAgainAt?: string | null;
  lastActivityAt?: string;
  next?: string | null;
  resolvedAt?: string | null;
  steer?: { text: string; at: string } | null;
  createdAt: string;
  updatedAt: string;
};

const toTask = (row: RawTaskRow) => {
  const { agentId, channelId, originConversationId, ...rest } = row;
  return {
    ...rest,
    botId: agentId,
    conversationId: channelId,
    threadId: row.threadId ?? null,
    why: row.why ?? null,
    suggestionId: row.suggestionId ?? null,
    sourceApp: row.sourceApp ?? null,
    sourceLink: row.sourceLink ?? null,
    originConversationId: originConversationId ?? null,
    failure: row.failure ?? null,
    failedAt: row.failedAt ?? null,
    next: row.next ?? null,
    resolvedAt: row.resolvedAt ?? null,
  };
};

export interface TaskStorePort {
  list(userId: string): Promise<readonly RawTaskRow[]>;
  get(userId: string, id: string): Promise<RawTaskRow>;
  resolve(userId: string, id: string): Promise<RawTaskRow>;
  reopen(userId: string, id: string): Promise<RawTaskRow>;
}

export interface TasksRouteDeps {
  coworker?: {
    tasks?: {
      store: TaskStorePort;
      runner: { again(userId: string, id: string): Promise<unknown> };
    };
  };
}

/** Org-scoped Tasks routes (7 chained routes). */
export function createTasksRoutes(deps: TasksRouteDeps) {
  const tasks = deps.coworker?.tasks;
  const run = O.svcRunner(
    tasks,
    "Tasks aren't available on this deployment.",
    (c, error) =>
      O.isNamedError(error, "TaskNotFoundError")
        ? O.notFound(c, error.message)
        : O.isNamedError(error, "TaskRefusedError")
          ? O.problem(c, 409, error.message)
          : O.problem(c, 503, "Couldn't load your tasks. Try again."),
  );
  const taskOp = (op: "get" | "resolve" | "reopen") => (c: O.OrgContext) =>
    run(c, async (t) =>
      c.json(
        {
          task: toTask(
            await t.store[op](c.var.actor.id, c.req.param("taskId") ?? ""),
          ),
        },
        200,
      ),
    );

  return O.orgFactory
    .createApp()
    .get("/tasks", route.list("listTasks", "tasks", S.taskSchema), (c) =>
      !tasks
        ? O.page(c, "tasks", [] as ReturnType<typeof toTask>[])
        : run(c, async (t) =>
            O.page(
              c,
              "tasks",
              (await t.store.list(c.var.actor.id)).map(toTask),
            ),
          ),
    )
    .get("/tasks/:taskId", route("getTask", S.taskWrapSchema), taskOp("get"))
    .get(
      "/tasks/:taskId/turns",
      route.list("listTaskTurns", "turns", S.rec),
      (c) =>
        !tasks
          ? O.page(c, "turns", [] as unknown[])
          : run(c, async (t) => {
              await t.store.get(c.var.actor.id, c.req.param("taskId"));
              return O.page(c, "turns", [] as unknown[]);
            }),
    )
    .post(
      "/tasks/:taskId/resolve",
      route("resolveTask", S.taskWrapSchema),
      taskOp("resolve"),
    )
    .post(
      "/tasks/:taskId/reopen",
      route("reopenTask", S.taskWrapSchema),
      taskOp("reopen"),
    )
    .post("/tasks/:taskId/retry", route("retryTask", S.taskWrapSchema), (c) =>
      run(c, async (t) => {
        const id = c.req.param("taskId");
        await t.runner.again(c.var.actor.id, id);
        return c.json(
          { task: toTask(await t.store.get(c.var.actor.id, id)) },
          200,
        );
      }),
    )
    .post("/tasks/:taskId/stop", route("stopTask", S.taskWrapSchema), (c) =>
      O.notAvailable(
        c,
        "Stop the task from its conversation.",
        "task_stop_unavailable",
      ),
    );
}

export type TasksRoutes = ReturnType<typeof createTasksRoutes>;
