import { describe, expect, test } from "bun:test";
import { createSeedChatMessage } from "@/components/chat/pending-chat-shell";
import {
  stashFirstMessage,
  takeFirstMessage,
} from "@/lib/channels/first-message";

describe("createSeedChatMessage", () => {
  test("creates a user BotChatMessage carrying text parts", () => {
    const message = createSeedChatMessage("hello", "id-1");
    expect(message).toEqual({
      id: "id-1",
      role: "user",
      parts: [{ type: "text", text: "hello" }],
    });
  });
});

describe("the first-message stash", () => {
  test("hands the message to the channel that was just created, a `/` skill still at its start", () => {
    stashFirstMessage("channel_a", "/tally-card hello");
    expect(takeFirstMessage("channel_a")).toEqual({
      text: "/tally-card hello",
      attachments: [],
    });
  });

  test("gives it up only once", () => {
    // Take-once prevents remounts from resending the first message.
    stashFirstMessage("channel_b", "hello");
    takeFirstMessage("channel_b");
    expect(takeFirstMessage("channel_b")).toBeNull();
  });

  test("has nothing for a channel that was opened normally", () => {
    expect(takeFirstMessage("channel_never_stashed")).toBeNull();
  });

  test("keeps two channels' messages apart", () => {
    stashFirstMessage("channel_c", "for c");
    stashFirstMessage("channel_d", "for d");
    expect(takeFirstMessage("channel_d")?.text).toBe("for d");
    expect(takeFirstMessage("channel_c")?.text).toBe("for c");
  });
});
