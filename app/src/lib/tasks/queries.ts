import { queryOptions } from "@tanstack/react-query";
import { listReactions } from "@/lib/api/domains/conversations";
import { getTask, listTasks, listTaskTurns } from "@/lib/api/domains/work";
import { allPages } from "@/lib/api/every-page";
import type { Reaction, Task, TaskTurn } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";

export type KnownTaskStatus =
  | "needs_input"
  | "working"
  | "resolved"
  | "failed"
  | "ready_for_review";
export type TaskStatus = string;
export type BotTask = Omit<
  Task,
  "botId" | "conversationId" | "originConversationId"
> & {
  agentId: string;
  channelId: string;
  originChannelId: string | null;
};

export const taskKeys = {
  all: ["tasks"] as const,
  list: ["tasks", "list"] as const,
  ones: ["tasks", "one"] as const,
  one: (id: string) => ["tasks", "one", id] as const,
  reactions: (threadId: string) => ["tasks", "reactions", threadId] as const,
  turns: (id: string) => ["tasks", "turns", id] as const,
};

export type { Reaction, TaskTurn };

const LIVE_MS = 3_000;
const QUIET_MS = 30_000;
const moving = (status: TaskStatus) =>
  status === "working" || status === "needs_input";

export function botTaskOf({
  botId,
  conversationId,
  originConversationId,
  ...rest
}: Task): BotTask {
  return {
    ...rest,
    agentId: botId,
    channelId: conversationId,
    originChannelId: originConversationId,
  };
}

export const taskListQueryOptions = () =>
  queryOptions({
    queryKey: taskKeys.list,
    queryFn: async (): Promise<BotTask[]> =>
      (
        await allPages("tasks", (p) =>
          listTasks(organizationId(), p, {
            fallback: "Couldn't load your tasks",
          }),
        )
      ).map(botTaskOf),
    refetchInterval: (query) =>
      query.state.data?.some((task) => moving(task.status))
        ? LIVE_MS
        : QUIET_MS,
  });

export const taskQueryOptions = (id: string) =>
  queryOptions({
    queryKey: taskKeys.one(id),
    queryFn: async (): Promise<BotTask> =>
      botTaskOf(
        (
          await getTask(organizationId(), id, {
            fallback: "Couldn't load this task",
          })
        ).task,
      ),
    refetchInterval: (query) =>
      query.state.data && moving(query.state.data.status) ? LIVE_MS : false,
  });

export const taskTurnsQueryOptions = (id: string, live = false) =>
  queryOptions({
    queryKey: taskKeys.turns(id),
    queryFn: (): Promise<TaskTurn[]> =>
      allPages("turns", (p) =>
        listTaskTurns(organizationId(), id, p, {
          fallback: "Couldn't load how long this task worked.",
        }),
      ),
    refetchInterval: live ? LIVE_MS : false,
  });

export const reactionsQueryOptions = (threadId: string) =>
  queryOptions({
    queryKey: taskKeys.reactions(threadId),
    queryFn: (): Promise<Reaction[]> =>
      allPages("reactions", (p) =>
        listReactions(
          organizationId(),
          { threadId, ...p },
          { fallback: "Couldn't load reactions." },
        ),
      ),
    staleTime: 10_000,
  });

export function liveStatus(status: TaskStatus, busy: boolean): TaskStatus {
  return busy && status !== "needs_input" ? "working" : status;
}

export const TASK_STATUS_LABEL: Record<KnownTaskStatus, string> = {
  ready_for_review: "Ready for review",
  needs_input: "Needs input",
  failed: "Failed",
  working: "Working",
  resolved: "Resolved",
};

export function taskStatusLabel(status: TaskStatus): string | null {
  return (TASK_STATUS_LABEL as Partial<Record<string, string>>)[status] ?? null;
}

export function couldNotFinish(failure: string | null): string {
  return failure ? `Couldn't finish: ${failure}.` : "Couldn't finish.";
}

export const TASK_FAILED_LABEL = "Couldn't finish";

export function failureSentence(failure: string): string {
  const said = failure.trim();
  if (!said) return said;
  const sentence = `${said[0]?.toUpperCase()}${said.slice(1)}`;
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}

export function canTryAgain(task: {
  status: TaskStatus;
  canTryAgain?: boolean;
}): boolean {
  return task.status === "failed" && task.canTryAgain !== false;
}

export function stoppedByYou(
  task: { status?: TaskStatus; stoppedAt?: string | null } | undefined,
): boolean {
  return task?.status === "failed" && Boolean(task.stoppedAt);
}

export const TASK_DONE_LABEL = "Done";
export const TASK_STOPPED_LABEL = "Stopped";
export const TASK_STOPPED =
  "You stopped this. Anything it had already done stays done.";
