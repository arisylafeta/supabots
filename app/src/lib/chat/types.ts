import type { useChat } from "@ai-sdk/react";

export const CHAT_CSRF_HEADER = "x-botos-chat";
export const CHAT_CSRF_VALUE = "1";
export type ChannelRunStatus =
  | "running"
  | "waiting_input"
  | "completed"
  | "stopped"
  | "failed";
export type ActiveRunInfo = { id: string; status: ChannelRunStatus };

export type StoredChatMessagePart =
  | { type: "text"; text: string; state?: "streaming" | "done" }
  | { type: "reasoning"; text: string; state?: "streaming" | "done" }
  | { type: "file"; mediaType: string; url: string; filename?: string }
  | {
      type: `tool-${string}`;
      toolCallId: string;
      state:
        | "input-streaming"
        | "input-available"
        | "output-available"
        | "output-error"
        | "output-denied";
      input?: unknown;
      output?: unknown;
      errorText?: string;
    };

export type StoredChatMessage = {
  id: string;
  threadId: string;
  runId: string | null;
  seq: number;
  role: "user" | "assistant" | "system";
  parts: StoredChatMessagePart[];
  createdAt: string;
};
export type ChatMessagesResponse = {
  messages: StoredChatMessage[];
  activeRun: ActiveRunInfo | null;
};

type BaseChatPart = ReturnType<
  typeof useChat
>["messages"][number]["parts"][number];
export type BotChatMessageMetadata = {
  runId?: string | null;
  createdAt?: string;
  seq?: number;
};
export type BotChatMessagePart =
  | BaseChatPart
  | { type: "data-truncated"; id?: string; data: { refetch: boolean } };
export type BotChatMessage = {
  id: string;
  role: "system" | "user" | "assistant";
  metadata?: BotChatMessageMetadata;
  parts: BotChatMessagePart[];
};
export type SubmitToolOutputPayload = {
  runId: string;
  toolCallId: string;
  output: unknown;
  requestId?: string;
  expiresAt?: string;
};
export type SubmitToolOutputResult =
  | { ok: true }
  | { ok: false; status: number; error: string };

/** Convert a persisted `channel_messages` row into a `BotChatMessage`. */
export const toBotChatMessage = (row: StoredChatMessage): BotChatMessage => ({
  id: row.id,
  role: row.role,
  metadata: { runId: row.runId, createdAt: row.createdAt, seq: row.seq },
  parts: (row.parts ?? []).map((p): BotChatMessagePart => {
    if (p.type === "text" || p.type === "reasoning")
      return { type: p.type, text: p.text, state: p.state ?? "done" };
    if (p.type === "file")
      return {
        type: "file",
        mediaType: p.mediaType,
        url: p.url,
        ...(p.filename ? { filename: p.filename } : {}),
      };
    return {
      type: p.type,
      toolCallId: p.toolCallId,
      state: p.state,
      ...(p.input !== undefined ? { input: p.input } : {}),
      ...(p.output !== undefined ? { output: p.output } : {}),
      ...(p.errorText !== undefined ? { errorText: p.errorText } : {}),
    } as BotChatMessagePart;
  }),
});

/** Extract plain text from a `BotChatMessage` for voice context and live-turn deduplication. */
export const messagePlainText = (message: BotChatMessage): string =>
  message.parts
    .map((p) => (p.type === "text" ? p.text : ""))
    .filter(Boolean)
    .join("\n");
