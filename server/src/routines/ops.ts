import { type AuditStore, recordAuditEvent } from "../audit";
import type { RoutineRunner } from "./runner";
import { MINIMUM_INTERVAL_MS } from "./schedule";
import {
  NO_SHARED_CHANNEL,
  RoutineNotFoundError,
  type RoutineRefusalCode,
  RoutineRefusedError,
  type RoutineRunOutcome,
  type RoutineStore,
  type RoutineSummary,
} from "./store";

export const SWEEP_SILENCE_MS = MINIMUM_INTERVAL_MS;
export type RefusalRoute = "create" | "enable" | "run" | "runs" | "delete";

const PERSON_REFUSALS: Record<
  RefusalRoute,
  Partial<Record<RoutineRefusalCode, string>>
> = {
  create: {
    goal_not_found: "This Bot doesn't have that goal. Choose another one.",
    goal_complete:
      "That goal is complete, so a routine can't run it. Choose another one.",
    unknown_timezone:
      "Your browser's time zone isn't one Supabots knows. Ask your Bot to set this up instead.",
  },
  enable: {
    goal_complete:
      "Its goal is complete, so this schedule can't be switched on. To do it again, make a new routine.",
    unknown_timezone:
      "This routine's time zone isn't one Supabots knows. Ask its Bot to change its schedule.",
  },
  run: {},
  runs: {},
  delete: {},
};

export function classifyRoutineError(
  error: unknown,
  route: RefusalRoute,
): { status: 400 | 404; message: string } | null {
  if (error instanceof RoutineNotFoundError) {
    return { status: 404, message: error.message };
  }
  if (error instanceof RoutineRefusedError) {
    if (route === "create" && error.message.startsWith(NO_SHARED_CHANNEL)) {
      return {
        status: 400,
        message:
          "This Bot isn't in that conversation. Choose another one, or a new conversation.",
      };
    }
    return {
      status: 400,
      message:
        (error.code && PERSON_REFUSALS[route][error.code]) ?? error.message,
    };
  }
  return null;
}

export function sweepDto(sweptAt: Date | null, now = new Date()) {
  return {
    lastSweptAt: sweptAt?.toISOString() ?? null,
    working:
      sweptAt !== null && now.getTime() - sweptAt.getTime() <= SWEEP_SILENCE_MS,
  };
}

export function routineDto(r: RoutineSummary) {
  return {
    id: r.id,
    agentId: r.agentId,
    schedule: r.schedule,
    timezone: r.timezone,
    instruction: r.instruction,
    title: r.title,
    channel: {
      id: r.channelId,
      name: r.channelName,
      title: r.channelTitle,
      gone: r.channelDeleted,
    },
    enabled: r.enabled,
    nextRunAt: r.nextRunAt.toISOString(),
    lastRun: r.lastRun
      ? {
          status: r.lastRun.status as RoutineRunOutcome | null,
          at: r.lastRun.finishedAt?.toISOString() ?? null,
        }
      : null,
    goalId: r.goalId,
  };
}

export function parseCreateRoutineBody(
  body: Record<string, unknown> | null,
  keys: { bot: string; channel: string },
) {
  const text = (k: string): string | undefined => {
    const v = body?.[k];
    return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
  };
  const agentId = text(keys.bot);
  if (!agentId)
    return { ok: false as const, error: "Choose a Bot for this routine." };
  const instruction = text("instruction");
  if (!instruction)
    return { ok: false as const, error: "Say what the Bot should do." };
  const cron = text("cron");
  if (!cron) return { ok: false as const, error: "Choose when it runs." };
  const channelId = text(keys.channel);
  if (!channelId) {
    return {
      ok: false as const,
      error: "Choose a conversation for it to post in.",
    };
  }
  return {
    ok: true as const,
    value: {
      agentId,
      instruction,
      cron,
      channelId,
      title: text("title"),
      timezone: text("timezone"),
      goalId: text("goalId"),
    },
  };
}

export async function startRoutineManualRunOp(
  store: RoutineStore,
  runner: RoutineRunner,
  actorId: string,
  routineId: string,
  auditStore?: AuditStore,
) {
  const { runId } = await store.startManualRun(actorId, routineId);
  if (auditStore) {
    await recordAuditEvent(auditStore, {
      eventType: "routines.run_requested",
      targetType: "routine",
      targetId: routineId,
      actorUserId: actorId,
      payload: { runId, source: "manual" },
    }).catch(() => undefined);
  }
  void runner.run(runId).catch(() => {});
  return { accepted: true, runId };
}
