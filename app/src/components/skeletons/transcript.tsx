import type { ReactNode } from "react";
import { PendingChatShell } from "@/components/chat/pending-chat-shell";
import type { BotChatMessage } from "@/lib/chat/types";
import { cn } from "@/lib/utils";

export interface TranscriptSkeletonProps {
  /** So the composer's `+` holds its place from the first frame (disabled until the chat mounts). */
  channelId?: string;
  /** The model pill's reserved room, as the loaded chat will draw it (e.g. `<ModelPicker loading />`). */
  modelPicker?: ReactNode;
  className?: string;
}

const NO_MESSAGES: readonly BotChatMessage[] = [];
const ignoreSubmit = () => undefined;

/**
 * A conversation while its read is on the way: the unified `PendingChatShell` (`MessageList`
 * in its loading state + disabled docked `Composer`), keeping the exact same geometry as
 * `ChannelChat` so nothing shifts when messages arrive.
 */
export function TranscriptSkeleton({
  channelId,
  modelPicker,
  className,
}: TranscriptSkeletonProps) {
  return (
    <div
      className={cn(
        "relative isolate flex min-h-0 min-w-0 flex-1 flex-col",
        className,
      )}
      data-slot="transcript-skeleton"
    >
      <PendingChatShell
        {...(channelId ? { channelId } : {})}
        disabled
        loading
        messages={NO_MESSAGES}
        modelPicker={modelPicker}
        onSubmit={ignoreSubmit}
      />
    </div>
  );
}
