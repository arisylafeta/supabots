import type { UseChatOptions } from "@ai-sdk/react";
import type { RunErrorCategory } from "@openbot/shared/run-error";
import { tryClient } from "@/lib/client";
import {
  type BotChatMessage,
  CHAT_CSRF_HEADER,
  CHAT_CSRF_VALUE,
  type ChatMessagesResponse,
  type SubmitToolOutputPayload,
} from "./types";

type BotChatTransport = NonNullable<
  Extract<UseChatOptions<BotChatMessage>, { transport?: unknown }>["transport"]
>;
type UiStreamChunk =
  Awaited<ReturnType<BotChatTransport["sendMessages"]>> extends ReadableStream<
    infer Chunk
  >
    ? Chunk
    : never;

const CSRF = { [CHAT_CSRF_HEADER]: CHAT_CSRF_VALUE };
export const chatBasePath = (id: string) =>
  `/api/chat/${encodeURIComponent(id)}`;
export const chatMessagesPath = (id: string) => `${chatBasePath(id)}/messages`;
export const chatStreamPath = (id: string) => `${chatBasePath(id)}/stream`;
export const chatStopPath = (id: string) => `${chatBasePath(id)}/stop`;
export const chatSteerPath = (id: string) => `${chatBasePath(id)}/steer`;
export const chatErrorReportPath = (id: string) =>
  `${chatBasePath(id)}/error-report`;

const normHeaders = (h?: HeadersInit): Record<string, string> =>
  h ? Object.fromEntries(new Headers(h).entries()) : {};

async function readErrorSentence(
  res: Response,
  fallback: string,
): Promise<string> {
  const text = await res.text().catch(() => "");
  if (!text.trim()) return fallback;
  try {
    const p = JSON.parse(text) as { error?: unknown; detail?: unknown };
    if (typeof p.error === "string" && p.error.trim()) return p.error;
    if (typeof p.detail === "string" && p.detail.trim()) return p.detail;
  } catch {
    return text.trim();
  }
  return fallback;
}

/** Parses standard SSE (`data: <json>\n\n`, ending on `[DONE]`) with zero `ai` runtime dep. */
function parseSseChunks(
  body: ReadableStream<Uint8Array>,
): ReadableStream<UiStreamChunk> {
  const decoder = new TextDecoder();
  let buffer = "";
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  const emitBlock = (
    block: string,
    ctrl: ReadableStreamDefaultController<UiStreamChunk>,
  ) => {
    const lines = block
      .split("\n")
      .map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l))
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trimStart());
    const payload = lines.join("\n").trim();
    if (!payload) return false;
    if (payload === "[DONE]") return true;
    ctrl.enqueue(JSON.parse(payload) as UiStreamChunk);
    return false;
  };
  return new ReadableStream<UiStreamChunk>({
    start() {
      reader = body.getReader();
    },
    async pull(ctrl) {
      if (!reader) return ctrl.close();
      while (true) {
        const boundary = buffer.search(/\r?\n\r?\n/);
        if (boundary >= 0) {
          const sepLen =
            /\r?\n\r?\n/.exec(buffer.slice(boundary))?.[0].length ?? 2;
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + sepLen);
          if (emitBlock(block, ctrl)) {
            await reader.cancel().catch(() => {});
            ctrl.close();
          }
          return;
        }
        const chunk = await reader.read();
        if (chunk.done) {
          buffer += decoder.decode();
          if (buffer.trim()) emitBlock(buffer, ctrl);
          buffer = "";
          return ctrl.close();
        }
        buffer += decoder.decode(chunk.value, { stream: true });
      }
    },
    async cancel(reason) {
      await reader?.cancel(reason).catch(() => {});
    },
  });
}

export type BotChatTransportOptions = {
  getTurnOptions?: () => { modelOverride?: string; effort?: string };
};

export function createBotChatTransport(
  threadId: string,
  options: BotChatTransportOptions = {},
): BotChatTransport {
  const baseApi = chatBasePath(threadId);
  const streamApi = chatStreamPath(threadId);
  return {
    async sendMessages({ messages, trigger, abortSignal, body, headers }) {
      const latest = messages.at(-1);
      const turn = options.getTurnOptions?.() ?? {};
      const extra =
        body && typeof body === "object"
          ? (body as Record<string, unknown>)
          : {};
      const isRetry = trigger === "regenerate-message" || extra.retry === true;
      const modelOverride =
        typeof extra.modelOverride === "string"
          ? extra.modelOverride
          : turn.modelOverride;
      const effort =
        typeof extra.effort === "string" ? extra.effort : turn.effort;
      const includeMsg =
        latest !== undefined && (!isRetry || latest.role === "user");
      const res = await tryClient(baseApi, {
        method: "POST",
        headers: { ...normHeaders(headers), ...CSRF },
        body: {
          ...(isRetry ? { retry: true } : {}),
          ...(includeMsg
            ? { message: { id: latest.id, parts: latest.parts } }
            : {}),
          ...(modelOverride ? { modelOverride } : {}),
          ...(effort ? { effort } : {}),
        },
        ...(abortSignal ? { signal: abortSignal } : {}),
      });
      if (!res.ok)
        throw new Error(
          await readErrorSentence(res, "Couldn't send this message."),
        );
      return res.body
        ? parseSseChunks(res.body)
        : new ReadableStream<UiStreamChunk>({ start: (c) => c.close() });
    },
    async reconnectToStream({ headers }) {
      const res = await tryClient(streamApi, {
        method: "GET",
        headers: { ...normHeaders(headers), ...CSRF },
      });
      if (res.status === 204 || !res.body) return null;
      if (!res.ok)
        throw new Error(
          await readErrorSentence(res, "Couldn't reconnect to this reply."),
        );
      return parseSseChunks(res.body);
    },
  };
}

async function chatJson<T>(
  url: string,
  init: Parameters<typeof tryClient>[1],
  fallback: string,
  onConflict?: T,
): Promise<T> {
  const res = await tryClient(url, init);
  if (onConflict !== undefined && res.status === 409) return onConflict;
  if (!res.ok) throw new Error(await readErrorSentence(res, fallback));
  return (await res.json()) as T;
}

export async function fetchChatMessages(
  threadId: string,
  signal?: AbortSignal,
): Promise<ChatMessagesResponse> {
  const data = await chatJson<Partial<ChatMessagesResponse>>(
    chatMessagesPath(threadId),
    { method: "GET", ...(signal ? { signal } : {}) },
    "Couldn't load this conversation.",
  );
  return {
    messages: Array.isArray(data.messages) ? data.messages : [],
    activeRun: data.activeRun ?? null,
  };
}

export const stopChatRun = (threadId: string) =>
  chatJson<{ stopped: boolean; runId?: string; status?: string }>(
    chatStopPath(threadId),
    { method: "POST", headers: CSRF },
    "Couldn't stop this reply.",
    { stopped: false },
  );

export const steerChatRun = (threadId: string, message: string) =>
  chatJson<{ steered: boolean }>(
    chatSteerPath(threadId),
    { method: "POST", headers: CSRF, body: { message } },
    "Couldn't steer this reply.",
    { steered: false },
  );

export function postToolOutput(
  threadId: string,
  payload: SubmitToolOutputPayload,
  options: {
    modelOverride?: string;
    effort?: string;
    signal?: AbortSignal;
  } = {},
): Promise<Response> {
  return tryClient(chatBasePath(threadId), {
    method: "POST",
    headers: CSRF,
    body: {
      toolOutput: payload,
      ...(options.modelOverride
        ? { modelOverride: options.modelOverride }
        : {}),
      ...(options.effort ? { effort: options.effort } : {}),
    },
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

export type ReportChatRunErrorPayload = {
  botId?: string;
  runId?: string;
  rawMessage: string;
};

export const reportChatRunError = (
  threadId: string,
  payload: ReportChatRunErrorPayload,
) =>
  chatJson<{ logged: boolean; category?: RunErrorCategory }>(
    chatErrorReportPath(threadId),
    { method: "POST", headers: CSRF, body: payload },
    "Couldn't log this error.",
  );
