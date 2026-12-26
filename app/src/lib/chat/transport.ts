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

export function chatBasePath(threadId: string): string {
  return `/api/chat/${encodeURIComponent(threadId)}`;
}

export function chatMessagesPath(threadId: string): string {
  return `/api/chat/${encodeURIComponent(threadId)}/messages`;
}

export function chatStreamPath(threadId: string): string {
  return `/api/chat/${encodeURIComponent(threadId)}/stream`;
}

export function chatStopPath(threadId: string): string {
  return `/api/chat/${encodeURIComponent(threadId)}/stop`;
}

export function chatSteerPath(threadId: string): string {
  return `/api/chat/${encodeURIComponent(threadId)}/steer`;
}

export function chatErrorReportPath(threadId: string): string {
  return `/api/chat/${encodeURIComponent(threadId)}/error-report`;
}

function normalizeHeaderRecord(headers?: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  if (headers instanceof Headers) {
    headers.forEach((value, key) => {
      out[key] = value;
    });
    return out;
  }
  if (Array.isArray(headers)) {
    for (const [key, value] of headers) {
      out[key] = value;
    }
    return out;
  }
  for (const [key, value] of Object.entries(headers)) {
    if (value !== undefined) out[key] = value;
  }
  return out;
}

async function readErrorSentence(
  response: Response,
  fallback: string,
): Promise<string> {
  const text = await response.text().catch(() => "");
  if (!text.trim()) return fallback;
  try {
    const parsed = JSON.parse(text) as { error?: unknown; detail?: unknown };
    if (typeof parsed.error === "string" && parsed.error.trim()) {
      return parsed.error;
    }
    if (typeof parsed.detail === "string" && parsed.detail.trim()) {
      return parsed.detail;
    }
  } catch {
    return text.trim();
  }
  return fallback;
}

/**
 * Parses a standard SSE (`data: <json>\n\n`, terminating on `[DONE]`) stream into
 * typed UI message chunks with zero dependency on the `ai` runtime package.
 */
function parseSseChunks(
  body: ReadableStream<Uint8Array>,
): ReadableStream<UiStreamChunk> {
  const decoder = new TextDecoder();
  let buffer = "";
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;

  const emitBlock = (
    block: string,
    controller: ReadableStreamDefaultController<UiStreamChunk>,
  ): boolean => {
    const dataLines: string[] = [];
    for (const rawLine of block.split("\n")) {
      const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return false;
    const payload = dataLines.join("\n").trim();
    if (!payload) return false;
    if (payload === "[DONE]") return true;
    controller.enqueue(JSON.parse(payload) as UiStreamChunk);
    return false;
  };

  return new ReadableStream<UiStreamChunk>({
    start() {
      reader = body.getReader();
    },
    async pull(controller) {
      if (!reader) {
        controller.close();
        return;
      }
      while (true) {
        const boundary = buffer.search(/\r?\n\r?\n/);
        if (boundary >= 0) {
          const match = /\r?\n\r?\n/.exec(buffer.slice(boundary));
          const sepLen = match?.[0].length ?? 2;
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + sepLen);
          const done = emitBlock(block, controller);
          if (done) {
            await reader.cancel().catch(() => {});
            controller.close();
          }
          return;
        }
        const chunk = await reader.read();
        if (chunk.done) {
          buffer += decoder.decode();
          if (buffer.trim()) {
            emitBlock(buffer, controller);
            buffer = "";
          }
          controller.close();
          return;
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
  /** Dynamic getter for optional per-turn model override / reasoning effort. */
  getTurnOptions?: () => { modelOverride?: string; effort?: string };
};

/**
 * Native SSE chat transport wired to Supabots' `/api/chat/:threadId*` endpoints via `tryClient`:
 * - `POST /api/chat/:threadId` with `{ message: { id, parts }, modelOverride?, effort? }`
 * - `GET /api/chat/:threadId/stream` for `resume: true` / `resumeStream()`
 * - `x-botos-chat: 1` same-origin CSRF header on every request.
 */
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
      const includeMessage =
        latest !== undefined && (!isRetry || latest.role === "user");

      const response = await tryClient(baseApi, {
        method: "POST",
        headers: {
          ...normalizeHeaderRecord(headers),
          [CHAT_CSRF_HEADER]: CHAT_CSRF_VALUE,
        },
        body: {
          ...(isRetry ? { retry: true } : {}),
          ...(includeMessage
            ? {
                message: {
                  id: latest.id,
                  parts: latest.parts,
                },
              }
            : {}),
          ...(modelOverride ? { modelOverride } : {}),
          ...(effort ? { effort } : {}),
        },
        ...(abortSignal ? { signal: abortSignal } : {}),
      });

      if (!response.ok) {
        throw new Error(
          await readErrorSentence(response, "Couldn't send this message."),
        );
      }
      if (!response.body) {
        return new ReadableStream<UiStreamChunk>({
          start(controller) {
            controller.close();
          },
        });
      }
      return parseSseChunks(response.body);
    },

    async reconnectToStream({ headers }) {
      const response = await tryClient(streamApi, {
        method: "GET",
        headers: {
          ...normalizeHeaderRecord(headers),
          [CHAT_CSRF_HEADER]: CHAT_CSRF_VALUE,
        },
      });
      if (response.status === 204 || !response.body) {
        return null;
      }
      if (!response.ok) {
        throw new Error(
          await readErrorSentence(
            response,
            "Couldn't reconnect to this reply.",
          ),
        );
      }
      return parseSseChunks(response.body);
    },
  };
}

/** Load persisted messages and any active/paused run for a thread (`GET /api/chat/:threadId/messages`). */
export async function fetchChatMessages(
  threadId: string,
  signal?: AbortSignal,
): Promise<ChatMessagesResponse> {
  const response = await tryClient(chatMessagesPath(threadId), {
    method: "GET",
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      error?: unknown;
    } | null;
    throw new Error(
      typeof payload?.error === "string"
        ? payload.error
        : "Couldn't load this conversation.",
    );
  }
  const data = (await response.json()) as Partial<ChatMessagesResponse>;
  return {
    messages: Array.isArray(data.messages) ? data.messages : [],
    activeRun: data.activeRun ?? null,
  };
}

/** Stop the active run cleanly (`POST /api/chat/:threadId/stop`). */
export async function stopChatRun(
  threadId: string,
): Promise<{ stopped: boolean; runId?: string; status?: string }> {
  const response = await tryClient(chatStopPath(threadId), {
    method: "POST",
    headers: {
      [CHAT_CSRF_HEADER]: CHAT_CSRF_VALUE,
    },
  });
  if (response.status === 409) {
    return { stopped: false };
  }
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      error?: unknown;
    } | null;
    throw new Error(
      typeof payload?.error === "string"
        ? payload.error
        : "Couldn't stop this reply.",
    );
  }
  return (await response.json()) as {
    stopped: boolean;
    runId?: string;
    status?: string;
  };
}

/** Inject a live steering message into the active Pi run (`POST /api/chat/:threadId/steer`). */
export async function steerChatRun(
  threadId: string,
  message: string,
): Promise<{ steered: boolean }> {
  const response = await tryClient(chatSteerPath(threadId), {
    method: "POST",
    headers: {
      [CHAT_CSRF_HEADER]: CHAT_CSRF_VALUE,
    },
    body: { message },
  });
  if (response.status === 409) {
    return { steered: false };
  }
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      error?: unknown;
    } | null;
    throw new Error(
      typeof payload?.error === "string"
        ? payload.error
        : "Couldn't steer this reply.",
    );
  }
  return (await response.json()) as { steered: boolean };
}

/** Submit a human-wait / decision tool output via one-shot CAS (`POST /api/chat/:threadId`). */
export async function postToolOutput(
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
    headers: {
      [CHAT_CSRF_HEADER]: CHAT_CSRF_VALUE,
    },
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

/** Record a user-flagged run error for analytics (`POST /api/chat/:threadId/error-report`). */
export async function reportChatRunError(
  threadId: string,
  payload: ReportChatRunErrorPayload,
): Promise<{ logged: boolean; category?: RunErrorCategory }> {
  const response = await tryClient(chatErrorReportPath(threadId), {
    method: "POST",
    headers: {
      [CHAT_CSRF_HEADER]: CHAT_CSRF_VALUE,
    },
    body: payload,
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: unknown;
    } | null;
    throw new Error(
      typeof body?.error === "string" ? body.error : "Couldn't log this error.",
    );
  }
  return (await response.json()) as {
    logged: boolean;
    category?: RunErrorCategory;
  };
}
