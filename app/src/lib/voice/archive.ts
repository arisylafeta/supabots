import type { ActivityMessage, Message } from "@openbot/shared/ag-ui-types";
import type {
  SaveVoiceSessionInput,
  VoiceSessionRecord,
} from "@openbot/shared/voice-session";
import {
  infiniteQueryOptions,
  queryOptions,
  useQuery,
} from "@tanstack/react-query";
import {
  listVoiceSessions,
  saveVoiceSession as saveVoiceSessionAtApi,
} from "@/lib/api/domains/deliveries";
import { allPages, once } from "@/lib/api/every-page";
import type { VoiceSession } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { channelKeys } from "@/lib/channels/queries";
import { client } from "@/lib/client";
import { queryClient } from "@/query-client";
import { closingOf } from "./cut";
import {
  forgetVoiceCall,
  recoverVoiceCalls,
  rememberVoiceCall,
  voiceCallOwner,
} from "./outbox";

export const VOICE_CHAT_ACTIVITY = "openbot-voice-chat";
export type VoiceChatEntry = VoiceSessionRecord & {
  saveState?: "saving" | "unsaved";
  saveError?: string;
};
const keys = {
  archive: () => ["voice-session-archive"] as const,
  saved: (channelId: string) => ["voice-sessions", channelId] as const,
  pending: (channelId: string) => ["voice-session-drafts", channelId] as const,
};

/** A saved call as the API answers it, in the names the app uses: its conversation is `channelId`. */
function recordOf({
  conversationId,
  ...rest
}: VoiceSession): VoiceSessionRecord {
  return { ...rest, channelId: conversationId };
}

/** A call's length as a clock reads it: `00:33`, `12:04`, `75:10`. */
export function formatVoiceDuration(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)
    .toString()
    .padStart(2, "0")}:${(whole % 60).toString().padStart(2, "0")}`;
}

/** A saved call as the archive lists it: named by its conversation's Bot and title. */
export type VoiceSessionArchiveEntry = VoiceSessionRecord & {
  botId: string | null;
  botName: string | null;
  botAvatarSeed: string | null;
  channelTitle: string | null;
};

export type VoiceSessionArchivePage = {
  sessions: VoiceSessionArchiveEntry[];
  nextCursor: string | null;
};

/**
 * Every saved call across the person's conversations, newest first, a page at a time.
 *
 * `GET /api/voice/sessions` with no `channelId` answers this list; with one it answers that
 * conversation's history, which `voiceSessionQueryOptions` reads through the v2 API.
 */
export function voiceSessionsArchiveQueryOptions() {
  return infiniteQueryOptions({
    queryKey: keys.archive(),
    initialPageParam: null as string | null,
    queryFn: async ({
      pageParam,
      signal,
    }): Promise<VoiceSessionArchivePage> => {
      const query = new URLSearchParams({ limit: "50" });
      if (pageParam) query.set("cursor", pageParam);
      const response = await client(`/api/voice/sessions?${query}`, {
        signal,
        fallback: "Couldn't load voice chats.",
      });
      const page = (await response
        .json()
        .catch(() => null)) as Partial<VoiceSessionArchivePage> | null;
      if (!page || !Array.isArray(page.sessions))
        throw new Error("Couldn't load voice chats.");
      return { sessions: page.sessions, nextCursor: page.nextCursor ?? null };
    },
    getNextPageParam: (page) => page.nextCursor,
  });
}

const durationSec = (startedAt: string, endedAt: string) =>
  Math.max(0, Math.floor((Date.parse(endedAt) - Date.parse(startedAt)) / 1000));

function mergeVoiceEntries(
  saved: readonly VoiceSessionRecord[],
  pending: readonly VoiceChatEntry[],
): VoiceChatEntry[] {
  const entries = new Map<string, VoiceChatEntry>(
    saved.map((entry) => [entry.id, entry]),
  );
  for (const entry of pending)
    if (entry.saveState !== "unsaved" || !entries.has(entry.id))
      entries.set(entry.id, entry);
  return [...entries.values()].sort(
    (a, b) =>
      a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id),
  );
}

export function voiceSessionQueryOptions(channelId: string) {
  return queryOptions({
    queryKey: keys.saved(channelId),
    retry: false,
    queryFn: async ({ signal }): Promise<VoiceSessionRecord[]> => {
      const sessions = (
        await allPages(
          "sessions",
          (p) =>
            listVoiceSessions(organizationId(), channelId, p, {
              signal,
              fallback: "Could not load voice chats.",
            }),
          50,
        )
      ).map(recordOf);
      for (const session of sessions) forgetVoiceCall(session);
      return sessions;
    },
  });
}

function upsert<T extends { id: string }>(
  entries: T[] | undefined,
  entry: T,
): T[] {
  return [...(entries ?? []).filter((item) => item.id !== entry.id), entry];
}

/** Saves independently of the call's abort signal; hangup releases audio immediately. */
export function saveVoiceSession(
  input: SaveVoiceSessionInput,
  ownerId = voiceCallOwner(),
): void {
  const pending: VoiceChatEntry = {
    ...input,
    durationSeconds: durationSec(input.startedAt, input.endedAt),
    summary: null,
    summaryStatus: "failed",
    saveState: "saving",
  };
  const update = (entry: VoiceChatEntry) =>
    queryClient.setQueryData<VoiceChatEntry[]>(
      keys.pending(input.channelId),
      (entries) => upsert(entries, entry),
    );
  if (
    queryClient
      .getQueryData<VoiceChatEntry[]>(keys.pending(input.channelId))
      ?.some((entry) => entry.id === input.id && entry.saveState === "saving")
  )
    return;
  update(pending);
  const recoverable = rememberVoiceCall(input, ownerId);
  void (async () => {
    try {
      const { channelId, ...call } = input;
      const saved = await saveVoiceSessionAtApi(
        organizationId(),
        channelId,
        call,
        once(),
        {
          fallback: "Could not save this voice chat.",
          signal: AbortSignal.timeout(30_000),
          keepalive:
            new TextEncoder().encode(JSON.stringify(call)).byteLength < 60_000,
        },
      );
      if (!saved?.session) throw new Error("Could not save this voice chat.");
      const session = recordOf(saved.session);
      forgetVoiceCall(session, ownerId);
      queryClient.setQueryData<VoiceSessionRecord[]>(
        keys.saved(input.channelId),
        (entries) => upsert(entries, session),
      );
      update({
        ...session,
        ...(saved.notice === undefined ? {} : { saveError: saved.notice }),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: channelKeys.all }),
        queryClient.invalidateQueries({ queryKey: keys.archive() }),
      ]);
    } catch (error) {
      update({
        ...pending,
        saveState: "unsaved",
        saveError:
          (error instanceof Error
            ? error.message
            : "Could not save this voice chat.") +
          (recoverable
            ? ""
            : " Keep this page open to retry; browser recovery is unavailable."),
      });
    }
  })();
}

export function useVoiceArchive(channelId: string) {
  const saved = useQuery(voiceSessionQueryOptions(channelId), queryClient);
  const { data: pending = [] } = useQuery(
    {
      queryKey: keys.pending(channelId),
      queryFn: (): VoiceChatEntry[] => [],
      initialData: (): VoiceChatEntry[] =>
        recoverVoiceCalls(channelId).map((call) => ({
          ...call,
          durationSeconds: durationSec(call.startedAt, call.endedAt),
          summary: null,
          summaryStatus: "failed",
          saveState: "unsaved",
          saveError: "The page closed before saving was confirmed.",
        })),
      enabled: false,
      gcTime: Infinity,
    },
    queryClient,
  );
  return {
    entries: mergeVoiceEntries(saved.data ?? [], pending),
    error: saved.error,
    pending: saved.isPending,
  };
}

export async function loadVoiceArchive(
  channelId: string,
): Promise<VoiceChatEntry[]> {
  await queryClient.ensureQueryData(voiceSessionQueryOptions(channelId));
  return cachedVoiceArchive(channelId);
}

export function cachedVoiceArchive(channelId: string): VoiceChatEntry[] {
  return mergeVoiceEntries(
    queryClient.getQueryData<VoiceSessionRecord[]>(keys.saved(channelId)) ?? [],
    queryClient.getQueryData<VoiceChatEntry[]>(keys.pending(channelId)) ?? [],
  );
}

/*
 * One card message per call, kept for as long as the call object is: the transcript skips redrawing
 * a card whose message is the one it drew last time, and a fresh object on every render redrew every
 * voice-chat card on every token of a reply streaming below it.
 */
const cardMessages = new WeakMap<VoiceChatEntry, ActivityMessage>();

function cardMessageOf(call: VoiceChatEntry): ActivityMessage {
  let message = cardMessages.get(call);
  if (message === undefined) {
    message = {
      id: `voice-chat:${call.id}`,
      role: "activity",
      activityType: VOICE_CHAT_ACTIVITY,
      content: { call },
    };
    cardMessages.set(call, message);
  }
  return message;
}

/** Card position is anchored to the message preceding the call, ahead of its delegated work. */
export function withVoiceChats(
  messages: readonly Message[],
  calls: readonly VoiceChatEntry[],
): Message[] {
  const result: Message[] = [];
  const groups = new Map<string | null, ActivityMessage[]>();
  const ids = new Set(messages.map((message) => message.id));
  for (const call of calls) {
    const message = cardMessageOf(call);
    if (ids.has(message.id)) continue;
    const group = groups.get(call.anchorMessageId) ?? [];
    group.push(message);
    groups.set(call.anchorMessageId, group);
  }
  result.push(...(groups.get(null) ?? []));
  groups.delete(null);
  for (const message of messages) {
    result.push(message, ...(groups.get(message.id) ?? []));
    groups.delete(message.id);
  }
  // A missing anchor can occur while older history is unavailable; keep those calls readable.
  for (const group of groups.values()) result.push(...group);
  return result;
}

export function voiceArchiveContext(calls: readonly VoiceChatEntry[]): string {
  return closingOf(
    calls
      .slice(-6)
      .map(
        (call) =>
          `Voice chat (${call.startedAt}):\n${call.summary ?? call.transcript.map((entry) => `${entry.role}: ${entry.text}`).join("\n")}`,
      )
      .join("\n\n"),
    12000,
  );
}

export function voiceSessionInput(
  call: VoiceSessionRecord,
): SaveVoiceSessionInput {
  const { id, channelId, startedAt, endedAt, anchorMessageId, transcript } =
    call;
  return { id, channelId, startedAt, endedAt, anchorMessageId, transcript };
}

/**
 * Re-submits an already saved voice session through the idempotent save endpoint so the server
 * retries generating its summary, then refreshes the archive and conversation caches.
 */
export async function retryVoiceSessionSummary(
  call: VoiceSessionRecord,
): Promise<VoiceSessionRecord> {
  const { channelId, ...payload } = voiceSessionInput(call);
  const saved = await saveVoiceSessionAtApi(
    organizationId(),
    channelId,
    payload,
    once(),
    {
      fallback: "Couldn't retry the summary.",
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (!saved?.session) throw new Error("Couldn't retry the summary.");
  const session = recordOf(saved.session);
  if (
    queryClient.getQueryData<VoiceSessionRecord[]>(keys.saved(channelId)) !==
    undefined
  ) {
    queryClient.setQueryData<VoiceSessionRecord[]>(
      keys.saved(channelId),
      (entries) => upsert(entries, session),
    );
  }
  const pendingEntries = queryClient.getQueryData<VoiceChatEntry[]>(
    keys.pending(channelId),
  );
  if (pendingEntries?.some((entry) => entry.id === session.id)) {
    queryClient.setQueryData<VoiceChatEntry[]>(
      keys.pending(channelId),
      (entries) =>
        upsert(entries, {
          ...session,
          ...(saved.notice === undefined ? {} : { saveError: saved.notice }),
        }),
    );
  }
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: keys.saved(channelId) }),
    queryClient.invalidateQueries({ queryKey: keys.archive() }),
    queryClient.invalidateQueries({ queryKey: channelKeys.all }),
  ]);
  return session;
}
