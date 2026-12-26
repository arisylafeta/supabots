import type {
  SubmitToolOutputPayload,
  SubmitToolOutputResult,
} from "@/lib/chat/types";

export type ToolPartLike = {
  type: string;
  toolName?: string;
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

export type ToolBotInfo = {
  id: string;
  name: string;
  avatarSeed: string;
  href?: string;
};

export type ToolPartRendererProps = {
  part: ToolPartLike;
  agentId?: string;
  runId?: string | null;
  computerId?: string;
  /** True only when this part is still the latest item in the thread. */
  isLatest?: boolean;
  /** Optional lookup so `message_bot` rows can show the target Bot's avatar, name, and link. */
  botOf?: (botIdOrName: string) => ToolBotInfo | undefined;
  onSubmitToolOutput?: (
    payload: SubmitToolOutputPayload,
  ) => Promise<SubmitToolOutputResult>;
  /** Opens or focuses a workspace artifact tab in the Artifact Pane. */
  onOpenArtifact?: (artifactId: string) => void;
};
