import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const APP_SRC = join(import.meta.dir, "..", "..", "src");

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      walkTsFiles(full, out);
    } else if (
      (entry.endsWith(".ts") || entry.endsWith(".tsx")) &&
      !entry.includes(".test.")
    ) {
      out.push(full);
    }
  }
  return out;
}

describe("Wave 5 chat unification & layer discipline", () => {
  test("legacy chat monoliths and unused openbot-logo.png are completely removed", () => {
    const removedFiles = [
      "components/channels/chat-transcript.tsx",
      "components/channels/conversation-view.tsx",
      "components/channels/tool-activity.tsx",
      "components/channels/coding-tool-cards.tsx",
      "components/channels/chat-messages.ts",
      "components/channels/tool-boundary.tsx",
      "assets/openbot-logo.png",
    ];
    for (const rel of removedFiles) {
      expect(existsSync(join(APP_SRC, rel))).toBe(false);
    }
  });

  test("active chat surfaces wire unified MessageList / PendingChatShell / useChannelChat", () => {
    const channelChat = readFileSync(
      join(APP_SRC, "components/channels/channel-chat.tsx"),
      "utf8",
    );
    expect(channelChat).toContain("@/components/chat/message-list");
    expect(channelChat).toContain("@/lib/chat/use-channel-chat");

    const channelNew = readFileSync(
      join(APP_SRC, "routes/_authed/_app/channel/new.tsx"),
      "utf8",
    );
    expect(channelNew).toContain("@/components/chat/pending-chat-shell");
    expect(channelNew).not.toContain("conversation-view");

    const pendingStart = readFileSync(
      join(APP_SRC, "routes/_authed/_app/start.$startId.tsx"),
      "utf8",
    );
    expect(pendingStart).toContain("@/components/chat/pending-chat-shell");
    expect(pendingStart).not.toContain("conversation-view");

    const transcriptSkeleton = readFileSync(
      join(APP_SRC, "components/skeletons/transcript.tsx"),
      "utf8",
    );
    expect(transcriptSkeleton).toContain(
      "@/components/chat/pending-chat-shell",
    );
    expect(transcriptSkeleton).not.toContain("conversation-view");
  });

  test("app/src/lib maintains strict downward layering with zero imports from @/components/*", () => {
    const libFiles = walkTsFiles(join(APP_SRC, "lib"));
    const violations: string[] = [];
    for (const file of libFiles) {
      const text = readFileSync(file, "utf8");
      if (/from\s+["']@\/components\//.test(text)) {
        violations.push(relative(APP_SRC, file));
      }
    }
    expect(violations).toEqual([]);
  });
});
