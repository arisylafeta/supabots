import type { BotChatMessage } from "./types";

/** Retry delay when the device just woke up and Wi-Fi/cellular is still re-establishing. */
export const RESUME_RETRY_DELAY_MS = 800;
/** Cap consecutive automatic reconnects so a failing `/stream` endpoint cannot loop forever. */
export const MAX_RECONNECT_ATTEMPTS = 3;

const BROWSER_TYPE_ERROR_RE =
  /load failed|failed to fetch|networkerror|network error|bodystreambuffer was aborted/i;
const BROWSER_DISCONNECT_MESSAGE_RE =
  /load failed|network connection was lost|internet connection appears to be offline|bodystreambuffer was aborted/i;

/**
 * Returns true only for genuine browser/OS fetch-stream interruptions (such as iOS WebKit
 * suspending the PWA and aborting the active stream with `TypeError: Load failed`), never
 * for server-reported model or upstream provider failures.
 */
export function isTransientStreamDisconnectError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === "AbortError") return true;
  if (error instanceof TypeError && BROWSER_TYPE_ERROR_RE.test(error.message)) {
    return true;
  }
  return BROWSER_DISCONNECT_MESSAGE_RE.test(error.message);
}

export function lastLocalUserMessage(
  localMessages: readonly BotChatMessage[],
): BotChatMessage | undefined {
  for (let i = localMessages.length - 1; i >= 0; i -= 1) {
    if (localMessages[i]?.role === "user") {
      return localMessages[i];
    }
  }
  return undefined;
}

/**
 * Confirms that Postgres persisted the local user's latest turn AND a completed assistant reply
 * after it. Prevents an offline send failure in a multi-turn conversation from being mistaken for
 * a completed turn (which would overwrite the unsent user message and swallow 1-click Retry).
 */
export function hasConfirmedNewCompletedReply(
  localMessages: readonly BotChatMessage[],
  serverMessages: readonly BotChatMessage[],
): boolean {
  const lastLocalUser = lastLocalUserMessage(localMessages);
  if (!lastLocalUser) return false;

  const serverUserIdx = serverMessages.findIndex(
    (msg) => msg.id === lastLocalUser.id,
  );
  if (serverUserIdx === -1) return false;

  return serverMessages.slice(serverUserIdx + 1).some((msg) => {
    if (msg.role !== "assistant" || msg.parts.length === 0) return false;
    return msg.parts.some(
      (part) =>
        (part.type === "text" && part.text.trim().length > 0) ||
        part.type.startsWith("tool-"),
    );
  });
}

export type RecoveryController = {
  generation: number;
  phase: "idle" | "pending_visible" | "fetching" | "waiting_retry";
  abortController: AbortController | null;
  retryTimer: ReturnType<typeof setTimeout> | undefined;
  attempts: number;
  pendingOnError: boolean;
};

export function createRecoveryController(): RecoveryController {
  return {
    generation: 0,
    phase: "idle",
    abortController: null,
    retryTimer: undefined,
    attempts: 0,
    pendingOnError: false,
  };
}
