import type { ReactNode } from "react";
import { BotWorkingStripSlot } from "@/components/channels/bot-working-strip";
import {
  type AgentOption,
  type CommandOption,
  Composer,
  type ComposerDraft,
} from "@/components/channels/composer";
import { MessageList } from "@/components/chat/message-list";
import type { BotChatMessage } from "@/lib/chat/types";
import type { ComposerAttachmentLimits } from "@/lib/deployment/queries";
import type { BotAvatarDesign } from "@/lib/settings/bot-avatars";
import "@/components/channels/chat-liquid.css";

export interface PendingChatShellProps {
  messages: readonly BotChatMessage[];
  botId?: string;
  botName?: string;
  botSeed?: string;
  avatarDesign?: BotAvatarDesign | null;
  intro?: ReactNode;
  starterSuggestions?: ReactNode;
  notice?: ReactNode;
  loading?: boolean;
  busy?: boolean;
  channelId?: string;
  agents?: readonly AgentOption[];
  commands?: readonly CommandOption[];
  holdsFilesUntilSent?: boolean;
  attachmentLimits?: ComposerAttachmentLimits;
  modelPicker?: ReactNode;
  autoFocus?: boolean;
  disabled?: boolean;
  pending?: boolean;
  placeholder?: string;
  onSubmit: (draft: ComposerDraft) => void | Promise<void>;
}

/** Creates a single user `BotChatMessage` seed shown before a new channel finishes creating. */
export function createSeedChatMessage(
  text: string,
  id: string,
): BotChatMessage {
  return {
    id,
    role: "user",
    parts: text.trim() ? [{ type: "text", text }] : [],
  };
}

/**
 * Unified chat layout shared by pre-channel surfaces (`/channel/new`, `/start/$startId`, and
 * `TranscriptSkeleton`). Renders the exact same `MessageList` + floating Surface A `Composer`
 * column as `ChannelChat` so transitioning into a live channel produces zero layout jump.
 */
export function PendingChatShell({
  messages,
  botId,
  botName = "Bot",
  botSeed = "bot",
  avatarDesign,
  intro,
  starterSuggestions,
  notice,
  loading = false,
  busy = false,
  channelId,
  agents = [],
  commands,
  holdsFilesUntilSent = false,
  attachmentLimits,
  modelPicker,
  autoFocus = false,
  disabled = false,
  pending = false,
  placeholder,
  onSubmit,
}: PendingChatShellProps) {
  return (
    <div
      className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col"
      data-slot="pending-chat-shell"
    >
      <MessageList
        botName={botName}
        botSeed={botSeed}
        intro={intro}
        isStreaming={busy}
        loading={loading}
        messages={messages}
      />

      <div
        className="relative z-10 shrink-0 px-3 pt-1 pb-[max(0.75rem,calc(env(safe-area-inset-bottom,0px)*0.6))] [[data-keyboard-open]_&]:pb-2 md:px-6 md:pb-5"
        data-slot="composer-column"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col items-center">
          {notice ? <div className="w-full">{notice}</div> : null}
          {starterSuggestions}

          <div className="relative w-full">
            {busy ? (
              <BotWorkingStripSlot
                avatarDesign={avatarDesign}
                avatarSeed={botSeed}
                botId={botId}
                name={botName}
                step={{ status: "working", label: "Thinking" }}
              />
            ) : null}
            <Composer
              agents={agents}
              {...(attachmentLimits ? { attachmentLimits } : {})}
              autoFocus={autoFocus}
              {...(channelId ? { channelId } : {})}
              className="relative w-full"
              {...(commands ? { commands } : {})}
              compact
              disabled={disabled}
              holdsFilesUntilSent={holdsFilesUntilSent}
              modelPicker={modelPicker}
              onSubmit={onSubmit}
              pending={pending || busy}
              {...(placeholder ? { placeholder } : {})}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
