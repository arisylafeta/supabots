import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import {
  reopenTask,
  resolveTask,
  retryTask,
  stopTask,
} from "@/lib/api/domains/work";
import { invMut, once } from "@/lib/api/every-page";
import { organizationId } from "@/lib/api/request";
import { botLifecycleKeys } from "@/lib/bot-lifecycle/queries";
import { type BotTask, botTaskOf, taskKeys } from "./queries";

const KEYS = [taskKeys.all, botLifecycleKeys.attention] as const;

/** Mark a task done, or reopen one marked done. */
export const resolveTaskMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    KEYS,
    async ({ id, done }: { id: string; done: boolean }): Promise<BotTask> =>
      botTaskOf(
        (
          await (done ? resolveTask : reopenTask)(
            organizationId(),
            id,
            once(),
            {
              fallback: done
                ? "Couldn't mark this task done. Try again."
                : "Couldn't reopen this task. Try again.",
            },
          )
        ).task,
      ),
  );

/** Re-run a failed task in its own conversation (server deduplicates on turn count). */
export const tryTaskAgainMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    KEYS,
    async (id: string): Promise<BotTask> =>
      botTaskOf(
        (
          await retryTask(organizationId(), id, once(), {
            fallback: "Couldn't run this task again. Try again in a moment.",
          })
        ).task,
      ),
  );

/** Stop a running task and immediately seed its detail cache with the stopped state. */
export const stopTaskMutationOptions = (qc: QueryClient) =>
  mutationOptions({
    mutationFn: async (id: string): Promise<BotTask> =>
      botTaskOf(
        (
          await stopTask(organizationId(), id, once(), {
            fallback: "Couldn't stop this task. Try again.",
          })
        ).task,
      ),
    onSuccess: (task) => {
      qc.setQueryData(taskKeys.one(task.id), task);
      return Promise.all(
        KEYS.map((queryKey) => qc.invalidateQueries({ queryKey })),
      );
    },
  });
