/**
 * Structural TypeScript types for AG-UI messages and tool calls.
 *
 * Mirrors `@ag-ui/core` 1.0.2's message schema so the web app can type-check
 * transcripts, tool calls, and activity messages without pulling `@ag-ui/core`
 * (and its runtime/Zod surface) into `app/package.json`.
 */

export type SubagentRunId = string;

export type Metadata = Record<string, unknown>;

export type FunctionCall = {
  name: string;
  arguments: string;
};

export type ToolCall = {
  id: string;
  type: "function";
  function: FunctionCall;
  encryptedValue?: string;
  metadata?: Metadata;
};

export type DataSource = {
  type: "data";
  value: string;
  mimeType: string;
};

export type UrlSource = {
  type: "url";
  value: string;
  mimeType?: string;
};

export type FileSource = {
  type: "file";
  value: string;
  provider?: string;
  mimeType?: string;
};

export type PartSource = DataSource | UrlSource | FileSource;

export type TextPart = {
  type: "text";
  id?: string;
  text: string;
  metadata?: unknown;
};

export type ImagePart = {
  type: "image";
  id?: string;
  source: PartSource;
  metadata?: unknown;
};

export type AudioPart = {
  type: "audio";
  id?: string;
  source: PartSource;
  metadata?: unknown;
};

export type VideoPart = {
  type: "video";
  id?: string;
  source: PartSource;
  metadata?: unknown;
};

export type DocumentPart = {
  type: "document";
  id?: string;
  source: PartSource;
  metadata?: unknown;
};

export type ContentPart =
  | TextPart
  | ImagePart
  | AudioPart
  | VideoPart
  | DocumentPart;

export type Role =
  | "developer"
  | "system"
  | "assistant"
  | "user"
  | "tool"
  | "activity"
  | "reasoning";

export type DeveloperMessage = {
  subagentRunId?: SubagentRunId;
  id: string;
  role: "developer";
  name?: string;
  encryptedValue?: string;
  metadata?: Metadata;
  content: string;
};

export type SystemMessage = {
  subagentRunId?: SubagentRunId;
  id: string;
  role: "system";
  name?: string;
  encryptedValue?: string;
  metadata?: Metadata;
  content: string;
};

export type AssistantMessage = {
  subagentRunId?: SubagentRunId;
  id: string;
  role: "assistant";
  name?: string;
  encryptedValue?: string;
  metadata?: Metadata;
  content?: string;
  toolCalls?: ToolCall[];
};

export type UserMessage = {
  subagentRunId?: SubagentRunId;
  id: string;
  role: "user";
  name?: string;
  encryptedValue?: string;
  metadata?: Metadata;
  content: string | ContentPart[];
};

export type ToolMessage = {
  subagentRunId?: SubagentRunId;
  id: string;
  role: "tool";
  content: string | ContentPart[];
  toolCallId: string;
  error?: string;
  encryptedValue?: string;
  metadata?: Metadata;
};

export type ActivityMessage = {
  subagentRunId?: SubagentRunId;
  id: string;
  role: "activity";
  activityType: string;
  content: Record<string, unknown>;
  metadata?: Metadata;
};

export type ReasoningMessage = {
  subagentRunId?: SubagentRunId;
  id: string;
  role: "reasoning";
  content: string;
  encryptedValue?: string;
  metadata?: Metadata;
};

export type Message =
  | DeveloperMessage
  | SystemMessage
  | AssistantMessage
  | UserMessage
  | ToolMessage
  | ActivityMessage
  | ReasoningMessage;
