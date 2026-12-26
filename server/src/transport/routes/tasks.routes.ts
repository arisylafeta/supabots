import * as O from "../org";

const route = O.tagOp("Tasks");

const toTask = (row: object) => {
  const { agentId, channelId, originConversationId, ...rest } = row as Record<
    string,
    unknown
  >;
  return {
    ...rest,
    botId: agentId,
    conversationId: channelId,
    originConversationId:
      (originConversationId as string | null | undefined) ?? null,
  };
};

export interface TaskStorePort {
  list(userId: string): Promise<readonly object[]>;
  get(userId: string, id: string): Promise<object>;
  resolve(userId: string, id: string): Promise<object>;
  reopen(userId: string, id: string): Promise<object>;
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
        ? O.problem(c, 404, error.message)
        : O.isNamedError(error, "TaskRefusedError")
          ? O.problem(c, 409, error.message)
          : O.problem(c, 503, "Couldn't load your tasks. Try again."),
  );
  const taskOp =
    (op: "get" | "resolve" | "reopen") => (c: Parameters<typeof run>[0]) =>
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
    .get("/tasks", route("listTasks"), (c) =>
      !tasks
        ? c.json({ tasks: [], nextCursor: null }, 200)
        : run(c, async (t) =>
            c.json(
              {
                tasks: (await t.store.list(c.var.actor.id)).map(toTask),
                nextCursor: null,
              },
              200,
            ),
          ),
    )
    .get("/tasks/:taskId", route("getTask"), taskOp("get"))
    .get("/tasks/:taskId/turns", route("listTaskTurns"), (c) =>
      !tasks
        ? c.json({ turns: [], nextCursor: null }, 200)
        : run(c, async (t) => {
            await t.store.get(c.var.actor.id, c.req.param("taskId"));
            return c.json({ turns: [], nextCursor: null }, 200);
          }),
    )
    .post("/tasks/:taskId/resolve", route("resolveTask"), taskOp("resolve"))
    .post("/tasks/:taskId/reopen", route("reopenTask"), taskOp("reopen"))
    .post("/tasks/:taskId/retry", route("retryTask"), (c) =>
      run(c, async (t) => {
        const id = c.req.param("taskId");
        await t.runner.again(c.var.actor.id, id);
        return c.json(
          { task: toTask(await t.store.get(c.var.actor.id, id)) },
          200,
        );
      }),
    )
    .post("/tasks/:taskId/stop", route("stopTask"), (c) =>
      O.notAvailable(
        c,
        "Stop the task from its conversation.",
        "task_stop_unavailable",
      ),
    );
}

export type TasksRoutes = ReturnType<typeof createTasksRoutes>;
