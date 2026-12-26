import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  createRecoveryController,
  hasConfirmedNewCompletedReply,
  isTransientStreamDisconnectError,
  lastLocalUserMessage,
  MAX_RECONNECT_ATTEMPTS,
  RESUME_RETRY_DELAY_MS,
  type RecoveryController,
} from "./stream-recovery-helpers";
import { fetchChatMessages } from "./transport";
import {
  type ActiveRunInfo,
  type BotChatMessage,
  toBotChatMessage,
} from "./types";

export {
  createRecoveryController,
  hasConfirmedNewCompletedReply,
  isTransientStreamDisconnectError,
  lastLocalUserMessage,
  MAX_RECONNECT_ATTEMPTS,
  RESUME_RETRY_DELAY_MS,
  type RecoveryController,
};

export type UseStreamRecoveryOptions = {
  threadId: string;
  mountedThreadRef: RefObject<string | null>;
  chatStatus: string;
  chatStatusRef: RefObject<string>;
  chatErrorRef: RefObject<Error | undefined | null>;
  messagesRef: RefObject<readonly BotChatMessage[]>;
  setMessages: (messages: BotChatMessage[]) => void;
  setActiveRun: (run: ActiveRunInfo | null) => void;
  setLoadError: (error: string | null) => void;
  clearChatError: () => void;
  resumeStream: () => Promise<void>;
  stopLocal: () => Promise<void>;
};

/**
 * Encapsulates mobile PWA / WebKit stream resume & transient disconnect recovery (`f3b773b11`):
 * - `RecoveryController` generation guard & retry backoff
 * - `visibilitychange` / `pageshow` / `online` listeners for backgrounding & bfcache resume
 * - `safeResumeStream` with 204-completion fallback refetch
 * - Preserves unsent local user messages on offline errors so 1-click Retry stays intact.
 */
export function useStreamRecovery({
  threadId,
  mountedThreadRef,
  chatStatus,
  chatStatusRef,
  chatErrorRef,
  messagesRef,
  setMessages,
  setActiveRun,
  setLoadError,
  clearChatError,
  resumeStream,
  stopLocal,
}: UseStreamRecoveryOptions) {
  const [recoveringStream, setRecoveringStream] = useState(false);
  const wasHiddenRef = useRef(false);
  const recoveryRef = useRef<RecoveryController>(createRecoveryController());

  const cancelRecovery = useCallback((clearUi = true) => {
    const rec = recoveryRef.current;
    rec.generation += 1;
    rec.phase = "idle";
    rec.pendingOnError = false;
    if (rec.retryTimer !== undefined) {
      clearTimeout(rec.retryTimer);
      rec.retryTimer = undefined;
    }
    if (rec.abortController) {
      rec.abortController.abort();
      rec.abortController = null;
    }
    if (clearUi) {
      setRecoveringStream(false);
    }
  }, []);

  const safeResumeStream = useCallback(
    (targetThread: string) => {
      const gen = recoveryRef.current.generation;
      void resumeStream()
        .then(async () => {
          if (
            mountedThreadRef.current !== targetThread ||
            recoveryRef.current.generation !== gen
          ) {
            return;
          }
          // If `/stream` returned 204 because the run finished between GET /messages and
          // GET /stream, AI SDK resolves with status "ready" without firing onFinish/onError.
          // Pull the completed server state once so activeRun doesn't stay stuck "running".
          if (chatStatusRef.current === "ready") {
            try {
              const data = await fetchChatMessages(targetThread);
              if (
                mountedThreadRef.current !== targetThread ||
                recoveryRef.current.generation !== gen
              ) {
                return;
              }
              setMessages(data.messages.map(toBotChatMessage));
              setActiveRun(data.activeRun);
              setLoadError(null);
            } catch {
              if (mountedThreadRef.current === targetThread) {
                setActiveRun(null);
              }
            }
          }
        })
        .catch(() => {
          if (mountedThreadRef.current === targetThread) {
            setActiveRun(null);
          }
        });
    },
    [
      chatStatusRef,
      mountedThreadRef,
      resumeStream,
      setActiveRun,
      setLoadError,
      setMessages,
    ],
  );

  const recoverFromDisconnect = useCallback(
    async ({
      mode,
      retried = false,
    }: {
      mode: "error_recovery" | "foreground_sync";
      retried?: boolean;
    }) => {
      const targetThread = threadId;
      if (mountedThreadRef.current !== targetThread) return;

      // Never interfere with a brand-new outgoing send or overwrite an error state on routine refocus.
      if (
        mode === "foreground_sync" &&
        (chatStatusRef.current === "submitted" ||
          chatStatusRef.current === "error")
      ) {
        return;
      }

      if (mode === "error_recovery") {
        if (recoveryRef.current.attempts >= MAX_RECONNECT_ATTEMPTS) {
          cancelRecovery(true);
          return;
        }
      }

      // Cancel any superseded recovery timer/fetch before starting this generation.
      cancelRecovery(false);
      const rec = recoveryRef.current;
      const gen = rec.generation;
      const controller = new AbortController();
      rec.abortController = controller;
      rec.phase = "fetching";

      if (mode === "error_recovery") {
        if (!retried) {
          rec.attempts += 1;
        }
        setRecoveringStream(true);
      }

      try {
        const data = await fetchChatMessages(targetThread, controller.signal);
        if (
          mountedThreadRef.current !== targetThread ||
          rec.generation !== gen ||
          controller.signal.aborted
        ) {
          return;
        }

        const nextMessages = data.messages.map(toBotChatMessage);

        const applyRecoveredState = (clearError: boolean) => {
          setMessages(nextMessages);
          setActiveRun(data.activeRun);
          setLoadError(null);
          if (clearError) clearChatError();
          setRecoveringStream(false);
          rec.phase = "idle";
        };

        if (mode === "foreground_sync") {
          if (
            chatStatusRef.current === "submitted" ||
            chatStatusRef.current === "error"
          ) {
            return;
          }
          if (chatStatusRef.current === "streaming") {
            // Only intervene on a potentially frozen iOS socket if the server confirms the run
            // is no longer running AND has a completed reply for the current turn.
            if (
              data.activeRun?.status !== "running" &&
              hasConfirmedNewCompletedReply(messagesRef.current, nextMessages)
            ) {
              await stopLocal().catch(() => {});
              if (
                mountedThreadRef.current !== targetThread ||
                rec.generation !== gen
              ) {
                return;
              }
              setMessages(nextMessages);
              setActiveRun(data.activeRun);
              setLoadError(null);
            }
            return;
          }

          setMessages(nextMessages);
          setActiveRun(data.activeRun);
          setLoadError(null);
          if (data.activeRun?.status === "running") {
            safeResumeStream(targetThread);
          }
          return;
        }

        // mode === "error_recovery"
        const lastLocalUser = lastLocalUserMessage(messagesRef.current);
        const turnPersisted =
          !lastLocalUser ||
          nextMessages.some((msg) => msg.id === lastLocalUser.id);
        if (!turnPersisted) {
          // Local user message never reached Postgres (e.g. offline send while an older run was
          // waiting_input): keep local messages and surface the error so 1-click Retry stays intact.
          setActiveRun(data.activeRun);
          setRecoveringStream(false);
          rec.phase = "idle";
          return;
        }

        if (data.activeRun?.status === "running") {
          applyRecoveredState(true);
          safeResumeStream(targetThread);
          return;
        }

        if (
          data.activeRun?.status === "waiting_input" ||
          hasConfirmedNewCompletedReply(messagesRef.current, nextMessages)
        ) {
          applyRecoveredState(true);
          return;
        }

        // Server does not have an active run or a new completed reply for this turn:
        // preserve local messages and surface the error so 1-click Retry stays intact.
        setActiveRun(data.activeRun);
        setRecoveringStream(false);
        rec.phase = "idle";
      } catch {
        if (
          mountedThreadRef.current !== targetThread ||
          rec.generation !== gen ||
          controller.signal.aborted
        ) {
          return;
        }
        const isVisible =
          typeof document === "undefined" ||
          document.visibilityState === "visible";

        if (mode === "error_recovery" && !retried && isVisible) {
          rec.phase = "waiting_retry";
          rec.retryTimer = setTimeout(() => {
            if (
              mountedThreadRef.current !== targetThread ||
              rec.generation !== gen
            ) {
              return;
            }
            rec.retryTimer = undefined;
            void recoverFromDisconnect({
              mode: "error_recovery",
              retried: true,
            });
          }, RESUME_RETRY_DELAY_MS);
          return;
        }

        rec.phase = "idle";
        if (mode === "error_recovery") {
          setRecoveringStream(false);
        }
      } finally {
        if (rec.abortController === controller) {
          rec.abortController = null;
        }
        if (rec.generation === gen && rec.phase === "fetching") {
          rec.phase = "idle";
          if (mode === "error_recovery") {
            setRecoveringStream(false);
          }
        }
      }
    },
    [
      cancelRecovery,
      chatStatusRef,
      clearChatError,
      messagesRef,
      mountedThreadRef,
      safeResumeStream,
      setActiveRun,
      setLoadError,
      setMessages,
      stopLocal,
      threadId,
    ],
  );

  // Catch any error_recovery flagged in onError if chat.status commits to "error" after an earlier abort.
  useEffect(() => {
    if (chatStatus !== "error" || !recoveryRef.current.pendingOnError) return;
    recoveryRef.current.pendingOnError = false;
    if (recoveryRef.current.phase === "idle") {
      void recoverFromDisconnect({ mode: "error_recovery" });
    }
  }, [chatStatus, recoverFromDisconnect]);

  // Reattach to background runs or silently sync when returning from app background / bfcache / offline.
  useEffect(() => {
    if (typeof document === "undefined" || typeof window === "undefined") {
      return;
    }

    const handleResume = () => {
      const rec = recoveryRef.current;
      // Ignore duplicate iOS wake bursts (visibilitychange + pageshow + online) while a fetch is already in flight.
      if (rec.phase === "fetching") return;

      // Reset reconnect attempt cap on a genuine hidden -> visible foreground transition.
      if (wasHiddenRef.current) {
        rec.attempts = 0;
      }

      const hasTransientError =
        chatErrorRef.current !== null &&
        chatErrorRef.current !== undefined &&
        isTransientStreamDisconnectError(chatErrorRef.current);
      const needsErrorRecovery =
        rec.phase === "pending_visible" ||
        rec.phase === "waiting_retry" ||
        hasTransientError;

      if (needsErrorRecovery) {
        wasHiddenRef.current = false;
        void recoverFromDisconnect({ mode: "error_recovery" });
        return;
      }

      if (!wasHiddenRef.current) return;
      wasHiddenRef.current = false;
      void recoverFromDisconnect({ mode: "foreground_sync" });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        wasHiddenRef.current = true;
        return;
      }
      if (document.visibilityState === "visible") {
        handleResume();
      }
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        wasHiddenRef.current = true;
        handleResume();
      }
    };

    const handleOnline = () => {
      const rec = recoveryRef.current;
      if (rec.phase === "fetching") return;
      if (
        rec.phase === "pending_visible" ||
        rec.phase === "waiting_retry" ||
        (chatErrorRef.current !== null &&
          chatErrorRef.current !== undefined &&
          isTransientStreamDisconnectError(chatErrorRef.current))
      ) {
        handleResume();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pageshow", handlePageShow);
    window.addEventListener("online", handleOnline);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("online", handleOnline);
    };
  }, [chatErrorRef, recoverFromDisconnect]);

  const handleStreamError = useCallback(
    (error: unknown) => {
      if (!isTransientStreamDisconnectError(error)) {
        cancelRecovery(true);
        return;
      }

      if (recoveryRef.current.attempts >= MAX_RECONNECT_ATTEMPTS) {
        cancelRecovery(true);
        return;
      }

      const isHidden =
        typeof document !== "undefined" &&
        document.visibilityState === "hidden";

      if (isHidden) {
        // Mobile OS (e.g. iOS PWA) suspends network sockets while backgrounded.
        // Suppress the synthetic disconnect error and reattach once the app returns to foreground.
        cancelRecovery(false);
        recoveryRef.current.phase = "pending_visible";
        setRecoveringStream(true);
        return;
      }

      // Note: @ai-sdk/react invokes onError synchronously before chat.status commits to "error",
      // so we trigger recovery immediately in error_recovery mode (bypassing active-status checks)
      // and also flag pendingOnError for the status effect.
      recoveryRef.current.pendingOnError = true;
      setRecoveringStream(true);
      void recoverFromDisconnect({ mode: "error_recovery" });
    },
    [cancelRecovery, recoverFromDisconnect],
  );

  const resetAttempts = useCallback(() => {
    recoveryRef.current.attempts = 0;
  }, []);

  const resetForThreadSwitch = useCallback(() => {
    wasHiddenRef.current = false;
    recoveryRef.current.attempts = 0;
    cancelRecovery(true);
  }, [cancelRecovery]);

  return {
    recoveringStream,
    cancelRecovery,
    safeResumeStream,
    handleStreamError,
    resetAttempts,
    resetForThreadSwitch,
  };
}
