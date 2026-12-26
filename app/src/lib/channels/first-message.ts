import type { Attachment } from "@/lib/chat/attachment-types";

/**
 * The message a channel was created by, waiting for the screen that will send it.
 *
 * Stored in an in-memory map rather than router history state so taking is destructive (a
 * component that mounts twice cannot send the same message twice) and reloads rely on Postgres
 * thread replay instead of stale client state.
 */
export type FirstMessage = {
  /**
   * The words, with a `/` skill still at their start as `/<command>`: the server finds the skill
   * there and gives the Bot its instructions, for the first message as for every later one.
   */
  text: string;
  /**
   * The files the first message carries, already stored in the new channel (`uploadHeldFiles`),
   * so it is sent with them as any later message would be.
   */
  attachments: readonly Attachment[];
};

const firstMessages = new Map<string, FirstMessage>();

export function stashFirstMessage(
  channelId: string,
  text: string,
  attachments: readonly Attachment[] = [],
): void {
  firstMessages.set(channelId, { text, attachments });
}

/** Read the pending first message and forget it. Null for a channel opened any other way. */
export function takeFirstMessage(channelId: string): FirstMessage | null {
  const message = firstMessages.get(channelId) ?? null;
  firstMessages.delete(channelId);
  return message;
}
