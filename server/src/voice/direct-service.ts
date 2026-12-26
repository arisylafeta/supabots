import type { VoiceSessionRecord } from "@openbot/shared/voice-session";
import type { AgentProfileStore } from "../agents/profile-store";
import type { AgentActor } from "../agents/profile-types";
import type { AppVariables } from "../auth/guards";
import type { ChannelStore } from "../channels/channel-types";
import type { VoiceConfig } from "./config";
import {
  createVoiceProvider,
  isVoiceSdp,
  type VoiceConnection,
  VoiceError,
  type VoiceProvider,
} from "./provider";
import type { VoiceSessionStore } from "./sessions";
import { parseVoiceSessionInput, VoiceSessionError } from "./sessions";
import type { VoiceSummarizer } from "./summary";

export type VoiceSessionServices = {
  store: VoiceSessionStore;
  summarize: VoiceSummarizer;
  channels: Pick<ChannelStore, "recordActivity">;
};

const VOICE_HANDSHAKE_TIMEOUT_MS = 20_000;
const ATTEMPT_WINDOW_MS = 60_000;
const MAX_ATTEMPTS = 5;
const MAX_TRACKED_USERS = 1024;

export type DirectVoiceResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 429 | 502 | 503 | 504;
      detail: string;
      code?: string;
      extra?: Record<string, unknown>;
      retryAfter?: string;
    };

export async function connectWithCancellation(
  provider: VoiceProvider,
  input: Parameters<VoiceProvider["connect"]>[0],
): Promise<VoiceConnection> {
  const { signal } = input;
  let abort: () => void = () => {};
  try {
    return await Promise.race([
      provider.connect(input),
      new Promise<never>((_resolve, reject) => {
        abort = () => reject(signal.reason);
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
      }),
    ]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

export function createDirectVoiceService(deps: {
  voiceConfig?: VoiceConfig;
  provider?: VoiceProvider;
  channels?: Pick<ChannelStore, "get">;
  profiles?: Pick<AgentProfileStore, "get">;
  sessions?: VoiceSessionServices;
  learningForAgent?: (agentId: string) => Promise<boolean>;
}) {
  const provider: VoiceProvider | undefined =
    deps.provider ??
    (deps.voiceConfig ? createVoiceProvider(deps.voiceConfig) : undefined);
  const activeCalls = new Set<string>();
  const attempts = new Map<string, { count: number; expires: number }>();
  const pendingSaves = new Map<string, Promise<VoiceSessionRecord>>();
  const activeSavers = new Set<string>();

  async function finishSession(
    saved: VoiceSessionRecord,
    actor: AgentActor,
    services: VoiceSessionServices,
  ): Promise<VoiceSessionRecord> {
    let session = saved;
    if (session.summaryStatus === "failed") {
      let summary: string | undefined;
      try {
        summary = await services.summarize(session.transcript);
      } catch {
        // Transcript is durable; recoverable by retry.
      }
      if (summary) {
        session = await services.store.summarize(actor, session.id, summary);
      }
    }
    await services.channels.recordActivity(
      actor,
      session.channelId,
      {
        text: `Voice chat${session.summary ? `: ${session.summary}` : ""}`,
        agentId: null,
        at: new Date(session.endedAt),
      },
      {
        id: `voice:${session.id}`,
        enrichFrom: session.summary ? "Voice chat" : undefined,
      },
    );
    return session;
  }

  const fail = (
    status: 400 | 403 | 404 | 409 | 429 | 502 | 503 | 504,
    detail: string,
    extra?: {
      code?: string;
      extra?: Record<string, unknown>;
      retryAfter?: string;
    },
  ): DirectVoiceResult<never> => ({ ok: false, status, detail, ...extra });
  const unconfigured = (detail = "Voice calls aren't set up yet.") =>
    fail(503, detail, { code: "voice_not_configured" });
  async function runSession<T>(
    fn: (services: VoiceSessionServices) => Promise<DirectVoiceResult<T>>,
  ): Promise<DirectVoiceResult<T>> {
    if (!deps.sessions)
      return unconfigured("Saving voice chats isn't set up yet.");
    try {
      return await fn(deps.sessions);
    } catch (error) {
      return error instanceof VoiceSessionError
        ? fail(error.status, error.message)
        : unconfigured("Couldn't save or load voice chats. Try again.");
    }
  }

  return {
    getConfiguration(): DirectVoiceResult<{
      transport: "webrtc" | "websocket";
    }> {
      if (!provider || !deps.channels || !deps.profiles) return unconfigured();
      return { ok: true, data: { transport: provider.transport } };
    },

    async startCall(
      actor: AppVariables["actor"],
      conversationId: string,
      body: { sdp?: unknown } | null,
      requestSignal: AbortSignal,
    ): Promise<DirectVoiceResult<VoiceConnection>> {
      if (!provider || !deps.channels || !deps.profiles) return unconfigured();
      if (!conversationId.trim() || conversationId.length > 256)
        return fail(400, "A channel and valid audio SDP are required.");
      const offer = body?.sdp;
      if (
        (provider.transport === "webrtc" || offer !== undefined) &&
        !isVoiceSdp(offer)
      )
        return fail(400, "A valid audio SDP offer is required.");
      const now = Date.now();
      for (const [id, att] of attempts) {
        if (att.expires <= now) attempts.delete(id);
      }
      const attempt = attempts.get(actor.id);
      if (
        activeCalls.has(actor.id) ||
        activeCalls.size >= 8 ||
        (attempt && attempt.count >= MAX_ATTEMPTS) ||
        (!attempt && attempts.size >= MAX_TRACKED_USERS)
      ) {
        return fail(429, "Too many call attempts. Try again in a moment.", {
          retryAfter: "60",
        });
      }
      attempts.set(actor.id, {
        count: (attempt?.count ?? 0) + 1,
        expires: attempt?.expires ?? now + ATTEMPT_WINDOW_MS,
      });
      activeCalls.add(actor.id);
      try {
        const channel = await deps.channels
          .get(actor, conversationId)
          .catch(() => "error" as const);
        if (channel === "error")
          return unconfigured("Couldn't load this conversation. Try again.");
        if (!channel) return fail(404, "Couldn't find that conversation.");
        if (!channel.active)
          return fail(409, "This conversation is no longer active.");
        const agentId = channel.agentIds[0];
        if (channel.agentIds.length !== 1 || !agentId)
          return fail(400, "Voice calls only work in a conversation with one Bot.");
        const profile = await deps.profiles
          .get(actor, agentId)
          .catch(() => "error" as const);
        if (profile === "error")
          return unconfigured("Couldn't load this Bot. Try again.");
        if (!profile || profile.deletedAt)
          return fail(404, "Couldn't find that Bot.");
        const timeout = new AbortController();
        const timer = setTimeout(
          () => timeout.abort(),
          VOICE_HANDSHAKE_TIMEOUT_MS,
        );
        const signal = AbortSignal.any([requestSignal, timeout.signal]);
        try {
          signal.throwIfAborted();
          const connection = await connectWithCancellation(provider, {
            sdp: typeof offer === "string" ? offer : undefined,
            agentName: profile.name,
            agentTitle: profile.title,
            agentRole: profile.roleDescription,
            learningEnabled: (await deps.learningForAgent?.(agentId)) ?? false,
            userId: actor.id,
            signal,
          });
          return { ok: true, data: connection };
        } catch (error) {
          return signal.aborted
            ? fail(504, "The call timed out or was cancelled. Try again.")
            : fail(
                502,
                error instanceof VoiceError
                  ? error.message
                  : "Couldn't start the call. Try again.",
              );
        } finally {
          clearTimeout(timer);
        }
      } finally {
        activeCalls.delete(actor.id);
      }
    },

    listAllSessions(
      actor: AppVariables["actor"],
      options: { limit?: number; cursor?: string } = {},
    ): Promise<DirectVoiceResult<Awaited<ReturnType<VoiceSessionStore["listAll"]>>>> {
      return runSession(async (services) =>
        (options.cursor?.length ?? 0) > 2048
          ? fail(400, "Invalid voice history cursor.")
          : { ok: true, data: await services.store.listAll(actor, options) },
      );
    },

    listSessions(
      actor: AppVariables["actor"],
      conversationId: string,
      cursor?: string,
    ): Promise<
      DirectVoiceResult<{
        sessions: VoiceSessionRecord[];
        nextCursor: string | null;
      }>
    > {
      return runSession(async (services) => {
        if ((cursor?.length ?? 0) > 2048)
          return fail(400, "Invalid voice history cursor.");
        if (!conversationId || conversationId.length > 256)
          return fail(400, "A valid channel is required.");
        const page = await services.store.list(actor, conversationId, cursor);
        return {
          ok: true,
          data: {
            sessions: page.sessions,
            nextCursor: page.nextCursor ?? null,
          },
        };
      });
    },

    saveSession(
      actor: AppVariables["actor"],
      conversationId: string,
      rawBody: Record<string, unknown>,
    ): Promise<DirectVoiceResult<{ session: VoiceSessionRecord }>> {
      return runSession(async (services) => {
        const input = parseVoiceSessionInput({
          ...rawBody,
          channelId: conversationId,
        });
        const saved = await services.store.save(actor, input);
        const key = JSON.stringify([actor.id, saved.id]);
        let work = pendingSaves.get(key);
        if (!work) {
          if (activeSavers.has(actor.id) || pendingSaves.size >= 8) {
            return fail(
              429,
              "Transcript saved. The summary isn't ready yet. Try again in a moment.",
              { extra: { session: saved }, retryAfter: "20" },
            );
          }
          activeSavers.add(actor.id);
          work = finishSession(saved, actor, services).finally(() => {
            pendingSaves.delete(key);
            activeSavers.delete(actor.id);
          });
          pendingSaves.set(key, work);
        }
        return { ok: true, data: { session: await work } };
      });
    },
  };
}
