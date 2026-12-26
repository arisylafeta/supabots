import type { QueryClient } from "@tanstack/react-query";
import {
  pauseBot,
  resetBot,
  resumeBot,
  stopBotHandoff,
} from "@/lib/api/domains/bots";
import {
  updateBotNotificationSettings,
  updateNotificationSettings,
} from "@/lib/api/domains/deliveries";
import { cancelFollowUp } from "@/lib/api/domains/work";
import { invMut, once } from "@/lib/api/every-page";
import { organizationId } from "@/lib/api/request";
import { channelKeys } from "@/lib/channels/queries";
import {
  type BotLifecycle,
  type BotNotify,
  botLifecycleKeys,
  type ResetPlan,
  type UpdateKind,
  type UpdateTransport,
} from "./queries";

const FALLBACK = "Bot operation failed";
const mut = <V, R>(qc: QueryClient, fn: (v: V) => Promise<R>) =>
  invMut(qc, [botLifecycleKeys.all], fn);

export const setBotPausedMutationOptions = (qc: QueryClient) =>
  mut(
    qc,
    async (v: { agentId: string; paused: boolean }): Promise<BotLifecycle> =>
      v.paused
        ? (
            await pauseBot(organizationId(), v.agentId, once(), {
              fallback: FALLBACK,
            })
          ).lifecycle
        : resumeBot(organizationId(), v.agentId, once(), {
            fallback: FALLBACK,
          }),
  );

/** How much one Bot may reach the person: their own setting for that Bot, through the API. */
export const setBotNotifyMutationOptions = (qc: QueryClient) =>
  mut(qc, (v: { agentId: string; notify: BotNotify }) =>
    updateBotNotificationSettings(
      organizationId(),
      "me",
      v.agentId,
      { notify: v.notify },
      once(),
      { fallback: FALLBACK },
    ),
  );

export const resetBotMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    // Conversations were deleted; the roster has to drop them.
    [botLifecycleKeys.all, channelKeys.all],
    async (agentId: string): Promise<ResetPlan> =>
      (
        await resetBot(
          organizationId(),
          agentId,
          { validateOnly: false },
          once(),
          { fallback: "Could not reset this Bot" },
        )
      ).deleted,
  );

export const stopHandoffMutationOptions = (qc: QueryClient) =>
  mut(qc, async (v: { agentId: string; id: string }) => {
    await stopBotHandoff(
      organizationId(),
      v.agentId,
      { handoffId: v.id },
      once(),
      { fallback: "Could not stop the delegated task" },
    );
  });

export const cancelFollowUpMutationOptions = (qc: QueryClient) =>
  mut(qc, async (v: { agentId: string; id: string }) => {
    await cancelFollowUp(organizationId(), v.agentId, v.id, once(), {
      fallback: "Could not cancel the follow-up",
    });
  });

export const setUpdateRoutingMutationOptions = (qc: QueryClient) =>
  mut(
    qc,
    async (v: { kind: UpdateKind; transports: UpdateTransport[] | "all" }) => {
      // One kind at a time, so a change on one device keeps the kinds another changed.
      await updateNotificationSettings(
        organizationId(),
        "me",
        { routing: { [v.kind]: v.transports } },
        once(),
        { fallback: "Could not save where updates go" },
      );
    },
  );
