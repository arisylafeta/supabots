import type { ConnectCodeResponse } from "@openbot/shared/recorder-api";
import {
  RECORDER_PAGE_MESSAGES,
  type RecorderPageMessage,
  type RecorderPageState,
} from "@openbot/shared/recorder-page";
import type { QueryClient } from "@tanstack/react-query";
import {
  createRecorderConnectCode,
  deleteRecorderConnection,
} from "@/lib/api/domains/runtime";
import { invMut, once } from "@/lib/api/every-page";
import { organizationId } from "@/lib/api/request";
import { sendRecorderPage } from "./bridge";
import { recorderKeys } from "./queries";

export const revokeRecorderConnectionMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [recorderKeys.all],
    async (connectionId: string): Promise<void> => {
      await deleteRecorderConnection(
        organizationId(),
        "me",
        connectionId,
        once(),
        {
          fallback: "Couldn't disconnect this browser.",
        },
      );
    },
  );

/** Mints a single-use connect code for the Recorder extension. */
export const mintRecorderConnectCode = (): Promise<ConnectCodeResponse> =>
  createRecorderConnectCode(organizationId(), "me", { via: "web" }, once(), {
    fallback: "Couldn't start connecting this browser.",
  });

const UNANSWERED = "The Supabots Recorder didn't answer. Try again.";

async function askRecorderHere(
  id: string,
  message: RecorderPageMessage,
): Promise<RecorderPageState> {
  const answer = await sendRecorderPage(id, message);
  if (!answer) throw new Error(UNANSWERED);
  if (!answer.ok) throw new Error(answer.error);
  return answer.state;
}

const RECORDER_KEYS = [recorderKeys.here(), recorderKeys.recordings()] as const;

export const recordHereMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    RECORDER_KEYS,
    (v: { id: string; title: string; narrate?: boolean }) =>
      askRecorderHere(v.id, {
        type: RECORDER_PAGE_MESSAGES.record,
        title: v.title,
        ...(v.narrate !== undefined ? { narrate: v.narrate } : {}),
      }),
  );

export const stopHereMutationOptions = (qc: QueryClient) =>
  invMut(qc, RECORDER_KEYS, (id: string) =>
    askRecorderHere(id, { type: RECORDER_PAGE_MESSAGES.stop }),
  );
