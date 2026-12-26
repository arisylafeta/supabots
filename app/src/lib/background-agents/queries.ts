import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
  backgroundAgentsStreamUrl,
  createBackgroundAgent,
  deleteBackgroundAgent,
  detectLocalBackgroundAgents,
  getDetectedLocalBackgroundAgents,
  grantBotBackgroundAgent,
  importBackgroundAgentRegistry,
  listAgentGrants,
  listBackgroundAgentRegistry,
  listBackgroundAgentSessions,
  listBackgroundAgents,
  listBotBackgroundAgents,
  probeBackgroundAgent,
  probeDraftBackgroundAgent,
  revokeBotBackgroundAgent,
  rotateBackgroundAgentToken,
  sendBackgroundAgentSessionAction,
  updateBackgroundAgent,
} from "./api";
import type {
  BackgroundAgentSession,
  CreateBackgroundAgentInput,
  ProbeDraftInput,
  SessionActionInput,
  UpdateBackgroundAgentInput,
} from "./types";

export const backgroundAgentKeys = {
  all: ["background-agents"] as const,
  list: (options?: { includeCatalog?: boolean; includeDetected?: boolean }) =>
    [...backgroundAgentKeys.all, "list", options ?? {}] as const,
  detail: (id: string) => [...backgroundAgentKeys.all, "detail", id] as const,
  grants: (id: string) => [...backgroundAgentKeys.all, "grants", id] as const,
  botGrants: (botId: string) =>
    [...backgroundAgentKeys.all, "bot-grants", botId] as const,
  registry: () => [...backgroundAgentKeys.all, "registry"] as const,
  detected: () => [...backgroundAgentKeys.all, "detected"] as const,
  sessions: (filters?: {
    botId?: string;
    backgroundAgentId?: string;
    status?: string;
  }) => [...backgroundAgentKeys.all, "sessions", filters ?? {}] as const,
  sessionDetail: (sessionId: string) =>
    [...backgroundAgentKeys.all, "session", sessionId] as const,
};

const bgQuery = <T, K extends readonly unknown[]>(
  queryKey: K,
  queryFn: (ctx: { signal: AbortSignal }) => Promise<T>,
  staleTime = 15_000,
) => queryOptions({ queryKey, queryFn, staleTime });

export const backgroundAgentsQueryOptions = (
  options: { includeCatalog?: boolean; includeDetected?: boolean } = {},
) =>
  bgQuery(backgroundAgentKeys.list(options), ({ signal }) =>
    listBackgroundAgents({ ...options, signal }),
  );
export const backgroundAgentGrantsQueryOptions = (id: string) =>
  bgQuery(backgroundAgentKeys.grants(id), ({ signal }) =>
    listAgentGrants(id, signal),
  );
export const botBackgroundAgentsQueryOptions = (botId: string) =>
  bgQuery(backgroundAgentKeys.botGrants(botId), ({ signal }) =>
    listBotBackgroundAgents(botId, signal),
  );
export const backgroundAgentRegistryQueryOptions = () =>
  bgQuery(
    backgroundAgentKeys.registry(),
    ({ signal }) => listBackgroundAgentRegistry(signal),
    60_000,
  );
export const detectedLocalBackgroundAgentsQueryOptions = () =>
  bgQuery(
    backgroundAgentKeys.detected(),
    ({ signal }) => getDetectedLocalBackgroundAgents(signal),
    30_000,
  );
export const backgroundAgentSessionsQueryOptions = (
  filters: {
    botId?: string;
    backgroundAgentId?: string;
    status?: string;
    limit?: number;
  } = {},
) =>
  bgQuery(
    backgroundAgentKeys.sessions(filters),
    ({ signal }) => listBackgroundAgentSessions({ ...filters, signal }),
    8_000,
  );

export const isActiveBackgroundSession = (
  session: BackgroundAgentSession,
): boolean =>
  session.status === "active" ||
  session.status === "running" ||
  session.status === "waiting_permission" ||
  session.status === "waiting_bot" ||
  session.status === "waiting_human";

export const isNeedsDecisionSession = (
  session: BackgroundAgentSession,
): boolean =>
  Boolean(session.pendingDecision) ||
  session.status === "waiting_permission" ||
  session.status === "waiting_human" ||
  session.runStatus === "waiting_permission" ||
  session.runStatus === "waiting_input";

export function useBackgroundAgentSessions(
  filters: {
    botId?: string;
    backgroundAgentId?: string;
    status?: string;
    limit?: number;
    refetchInterval?: number | false;
  } = {},
) {
  const { refetchInterval, ...rest } = filters;
  return useQuery({
    ...backgroundAgentSessionsQueryOptions(rest),
    ...(refetchInterval !== undefined ? { refetchInterval } : {}),
  });
}

function useBgInvalidatingMutation<V, R>(
  mutationFn: (vars: V) => Promise<R>,
  extraKeys?: (vars: V) => readonly (readonly unknown[])[],
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (_data, vars) => {
      for (const queryKey of extraKeys?.(vars) ?? []) {
        void queryClient.invalidateQueries({ queryKey });
      }
      void queryClient.invalidateQueries({ queryKey: backgroundAgentKeys.all });
    },
  });
}

export const useCreateBackgroundAgent = () =>
  useBgInvalidatingMutation((input: CreateBackgroundAgentInput) =>
    createBackgroundAgent(input),
  );
export const useUpdateBackgroundAgent = () =>
  useBgInvalidatingMutation(
    ({ id, input }: { id: string; input: UpdateBackgroundAgentInput }) =>
      updateBackgroundAgent(id, input),
  );
export const useDeleteBackgroundAgent = () =>
  useBgInvalidatingMutation((id: string) => deleteBackgroundAgent(id));
export const useProbeBackgroundAgent = () =>
  useBgInvalidatingMutation((id: string) => probeBackgroundAgent(id));
export const useProbeDraftBackgroundAgent = () =>
  useMutation({
    mutationFn: (input: ProbeDraftInput) => probeDraftBackgroundAgent(input),
  });
export const useToggleBotBackgroundAgentGrant = () =>
  useBgInvalidatingMutation(
    async ({
      backgroundAgentId,
      botId,
      granted,
      policy,
    }: {
      backgroundAgentId: string;
      botId: string;
      granted: boolean;
      policy?: "auto" | "ask";
    }) =>
      granted
        ? grantBotBackgroundAgent(
            backgroundAgentId,
            botId,
            policy ? { policy } : undefined,
          )
        : revokeBotBackgroundAgent(backgroundAgentId, botId),
    (vars) => [
      backgroundAgentKeys.grants(vars.backgroundAgentId),
      backgroundAgentKeys.botGrants(vars.botId),
    ],
  );
export const useRotateBackgroundAgentToken = () =>
  useBgInvalidatingMutation(
    ({
      id,
      action,
      target,
    }: {
      id: string;
      action: "rotate" | "revoke";
      target: "callback_token" | "webhook_secret";
    }) => rotateBackgroundAgentToken(id, { action, target }),
  );
export function useDetectLocalBackgroundAgents() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => detectLocalBackgroundAgents(),
    onSuccess: (data) => {
      queryClient.setQueryData(backgroundAgentKeys.detected(), data);
    },
  });
}
export const useImportBackgroundAgentRegistry = () =>
  useMutation({
    mutationFn: (input: {
      url?: string;
      agentId?: string;
      manifest?: unknown;
    }) => importBackgroundAgentRegistry(input),
  });
export const useBackgroundAgentSessionAction = () =>
  useBgInvalidatingMutation(
    ({ sessionId, input }: { sessionId: string; input: SessionActionInput }) =>
      sendBackgroundAgentSessionAction(sessionId, input),
    (vars) => [backgroundAgentKeys.sessionDetail(vars.sessionId)],
  );

const BACKGROUND_AGENT_STREAM_EVENTS = [
  "connected",
  "session.updated",
  "run.updated",
  "message.appended",
  "progress",
  "permission.requested",
  "permission.resolved",
  "agent.status",
  "bg.connected",
  "bg.session.updated",
  "bg.run.updated",
  "bg.permission.requested",
  "bg.input.requested",
  "bg.agent.updated",
] as const;

const STREAM_CONNECTED_EVENTS = new Set<string>(["connected", "bg.connected"]);
const STREAM_AGENT_EVENTS = new Set<string>([
  "agent.status",
  "bg.agent.updated",
]);
const STREAM_INVALIDATION_THROTTLE_MS = 1_500;

/** Live SSE subscription to `/api/background-agents/stream` with throttled cache invalidation. */
export function useBackgroundAgentStream(enabled = true) {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);
  const retryDelayRef = useRef(2_000);

  useEffect(() => {
    const EventSourceCtor =
      typeof window !== "undefined" ? window.EventSource : undefined;
    if (!enabled || !EventSourceCtor) return;

    let disposed = false;
    let source: InstanceType<typeof EventSourceCtor> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let pendingAgents = false;
    let pendingSessions = false;
    const pendingSessionIds = new Set<string>();

    const flushInvalidations = () => {
      flushTimer = null;
      if (disposed) return;
      if (pendingAgents) {
        pendingAgents = false;
        void queryClient.invalidateQueries({
          queryKey: [...backgroundAgentKeys.all, "list"],
        });
      }
      if (pendingSessions) {
        pendingSessions = false;
        void queryClient.invalidateQueries({
          queryKey: [...backgroundAgentKeys.all, "sessions"],
        });
      }
      if (pendingSessionIds.size > 0) {
        for (const sessionId of pendingSessionIds) {
          void queryClient.invalidateQueries({
            queryKey: backgroundAgentKeys.sessionDetail(sessionId),
          });
        }
        pendingSessionIds.clear();
      }
    };

    const scheduleFlush = () => {
      if (flushTimer || disposed) return;
      flushTimer = setTimeout(
        flushInvalidations,
        STREAM_INVALIDATION_THROTTLE_MS,
      );
    };

    const connect = () => {
      if (disposed) return;
      const es = new EventSourceCtor(backgroundAgentsStreamUrl(), {
        withCredentials: true,
      });
      source = es;
      const onConnected = () => {
        if (disposed) return;
        setConnected(true);
        retryDelayRef.current = 2_000;
      };
      const makeHandler = (eventName: string) => (event: Event) => {
        if (disposed) return;
        setConnected(true);
        retryDelayRef.current = 2_000;
        if (STREAM_AGENT_EVENTS.has(eventName)) {
          pendingAgents = true;
        } else {
          pendingSessions = true;
          const rawData = (event as MessageEvent).data;
          if (typeof rawData === "string" && rawData.startsWith("{")) {
            try {
              const parsed = JSON.parse(rawData) as { sessionId?: unknown };
              if (typeof parsed.sessionId === "string" && parsed.sessionId)
                pendingSessionIds.add(parsed.sessionId);
            } catch {}
          }
        }
        scheduleFlush();
      };
      for (const evt of BACKGROUND_AGENT_STREAM_EVENTS) {
        es.addEventListener(
          evt,
          STREAM_CONNECTED_EVENTS.has(evt) ? onConnected : makeHandler(evt),
        );
      }
      es.onerror = () => {
        setConnected(false);
        es.close();
        if (source === es) source = null;
        if (disposed) return;
        const delay = retryDelayRef.current;
        retryDelayRef.current = Math.min(30_000, delay * 2);
        retryTimer = setTimeout(connect, delay);
      };
    };

    connect();
    return () => {
      disposed = true;
      setConnected(false);
      if (retryTimer) clearTimeout(retryTimer);
      if (flushTimer) clearTimeout(flushTimer);
      if (source) {
        source.close();
        source = null;
      }
    };
  }, [enabled, queryClient]);

  return { connected };
}
