import { z } from "zod";

/** Canonical Zod 4 wire schemas for Routines, Check-ins, Follow-ups, Goals & Tasks. */

export const routineSchema = z.object({
  id: z.string(),
  botId: z.string(),
  schedule: z.string(),
  cron: z.string(),
  timezone: z.string(),
  instruction: z.string(),
  title: z.string().nullable(),
  conversation: z.object({
    id: z.string(),
    name: z.string().nullable(),
    title: z.string().nullable(),
    gone: z.boolean(),
  }),
  enabled: z.boolean(),
  nextRunAt: z.string(),
  lastRun: z
    .object({
      status: z.string().nullable(),
      at: z.string().nullable(),
    })
    .nullable(),
  goalId: z.string().nullable(),
  createdAt: z.string(),
});

export const ListRoutinesResponse = z.object({
  routines: z.array(routineSchema),
  nextCursor: z.string().nullable(),
});

export const CreateRoutineResponse = z.object({
  routine: routineSchema,
});

export const PauseRoutineResponse = z.object({ enabled: z.boolean() });
export const ResumeRoutineResponse = z.object({ enabled: z.boolean() });

export const RunRoutineResponse = z.object({
  accepted: z.boolean(),
  runId: z.string(),
});

export const routineRunSchema = z.object({
  id: z.string(),
  status: z.string(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  error: z.string().nullable(),
  source: z.string(),
});

export const ListRoutineRunsResponse = z.object({
  runs: z.array(routineRunSchema),
  nextCursor: z.string().nullable(),
});

export const checkInSchema = z
  .object({
    id: z.string(),
    botId: z.string(),
    conversationId: z.string(),
    lastRun: z.unknown().nullable(),
  })
  .passthrough();

export const ListCheckInsResponse = z.object({
  checkIns: z.array(checkInSchema),
  allowed: z.boolean(),
  nextCursor: z.string().nullable(),
});

export const CreateCheckInResponse = z.object({ checkIn: checkInSchema });
export const UpdateCheckInResponse = z.object({ checkIn: checkInSchema });
export const RunCheckInResponse = z.record(z.string(), z.unknown());

export const checkInItemSchema = z
  .object({
    id: z.string(),
    botId: z.string(),
    checkInId: z.string(),
  })
  .passthrough();

export const ListCheckInItemsResponse = z.object({
  checkInItems: z.array(checkInItemSchema),
  nextCursor: z.string().nullable(),
});

export const StartCheckInItemResponse = z.object({
  checkInItem: checkInItemSchema,
  task: z.object({ id: z.string(), conversationId: z.string() }),
});

export const DismissCheckInItemResponse = z.object({
  checkInItem: checkInItemSchema,
});

export const CancelFollowUpResponse = z.object({ cancelled: z.boolean() });

export const goalSchema = z
  .object({
    id: z.string(),
    botId: z.string(),
    conversationId: z.string(),
  })
  .passthrough();

export const ListGoalsResponse = z.object({
  goals: z.array(goalSchema),
  nextCursor: z.string().nullable(),
});

export const goalEnvelopeSchema = z.object({
  goal: goalSchema,
  sharedApps: z
    .object({
      approved: z.array(z.unknown()),
      needsApproval: z.array(z.unknown()),
    })
    .optional(),
});

export const CreateGoalResponse = goalEnvelopeSchema;
export const UpdateGoalResponse = goalEnvelopeSchema;
export const PauseGoalResponse = goalEnvelopeSchema;

export const RunGoalResponse = z.object({
  eventId: z.string(),
  duplicate: z.boolean(),
  runIds: z.array(z.string()),
});

export const goalRunSchema = z.object({
  id: z.string(),
  status: z.string(),
  replyText: z.string().nullable(),
  error: z.string().nullable(),
  waiting: z
    .object({
      kind: z.string(),
      requestId: z.string().optional(),
    })
    .nullable(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  createdAt: z.string(),
});

export const ListGoalRunsResponse = z.object({
  runs: z.array(goalRunSchema),
  nextCursor: z.string().nullable(),
});

export const goalTriggerSchema = z
  .object({
    id: z.string(),
    goalId: z.string(),
  })
  .passthrough();

export const ListGoalTriggersResponse = z.object({
  triggers: z.array(goalTriggerSchema),
  nextCursor: z.string().nullable(),
});

export const CreateGoalTriggerResponse = z.object({
  trigger: goalTriggerSchema,
  secret: z.string().nullable(),
  sharedApps: z.unknown().optional(),
});

export const EnableGoalTriggerResponse = z.object({
  trigger: goalTriggerSchema,
  sharedApps: z.unknown().optional(),
});

export const GetGoalTriggerSecretResponse = z.object({
  secret: z.string().nullable(),
});

export const githubEventSourceSchema = z.object({
  id: z.string(),
  source: z.literal("github"),
  repository: z.string(),
  createdAt: z.string(),
  webhookPath: z.string(),
});

export const ListGithubEventSourcesResponse = z.object({
  githubEventSources: z.array(githubEventSourceSchema),
  nextCursor: z.string().nullable(),
});

export const CreateGithubEventSourceResponse = z.object({
  githubEventSource: githubEventSourceSchema,
});

export const taskSchema = z
  .object({
    id: z.string(),
    botId: z.string(),
    conversationId: z.string(),
    originConversationId: z.string().nullable(),
  })
  .passthrough();

export const ListTasksResponse = z.object({
  tasks: z.array(taskSchema),
  nextCursor: z.string().nullable(),
});

export const GetTaskResponse = z.object({ task: taskSchema });
export const ResolveTaskResponse = z.object({ task: taskSchema });
export const RetryTaskResponse = z.object({ task: taskSchema });

export const ListTaskTurnsResponse = z.object({
  turns: z.array(z.unknown()),
  nextCursor: z.string().nullable(),
});
