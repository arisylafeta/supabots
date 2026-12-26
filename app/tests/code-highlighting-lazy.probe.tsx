import { afterAll, afterEach, beforeAll, expect, mock, test } from "bun:test";
import { realpathSync } from "node:fs";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { cleanup, render, waitFor } from "@testing-library/react";
import type { BotChatMessage } from "@/lib/chat/types";
import { settleReactWork } from "./settle-react-work";

/**
 * Shiki is fetched with the first code block, not with the conversation. `@streamdown/code` imports
 * Shiki's core and regex engine at its top, so whatever imports it statically puts them in the chunk
 * every chat surface loads. Its loads are counted here; what it hands back is the real module.
 */

let loads = 0;
const real = realpathSync(Bun.resolveSync("@streamdown/code", import.meta.dir));
mock.module("@streamdown/code", async () => {
  loads += 1;
  return await import(`${real}?real`);
});

beforeAll(() => {
  GlobalRegistrator.register({ url: "http://localhost/" });
});

afterEach(() => {
  cleanup();
});

afterAll(async () => {
  await settleReactWork();
  GlobalRegistrator.unregister();
});

test("a conversation loads Shiki only once it has code to highlight", async () => {
  const { MessageList } = await import("@/components/chat/message-list");
  const prose: BotChatMessage[] = [
    { id: "u1", role: "user", parts: [{ type: "text", text: "Hello" }] },
    {
      id: "a1",
      role: "assistant",
      parts: [{ type: "text", text: "Hi. What are we building?" }],
    },
  ];
  const view = render(
    <MessageList
      botName="Bot"
      botSeed="bot"
      isStreaming={false}
      messages={prose}
    />,
  );
  await view.findByText("Hi. What are we building?");
  expect(loads).toBe(0);
  cleanup();

  const code: BotChatMessage[] = [
    ...prose,
    {
      id: "a2",
      role: "assistant",
      parts: [
        {
          type: "text",
          text: ["```python", "def greet(name):", "    return name", "```"].join(
            "\n",
          ),
        },
      ],
    },
  ];
  const highlighted = render(
    <MessageList
      botName="Bot"
      botSeed="bot"
      isStreaming={false}
      messages={code}
    />,
  );
  await waitFor(() => {
    const keyword = Array.from(
      highlighted.container.querySelectorAll<HTMLElement>(
        '[data-streamdown="code-block-body"] code span',
      ),
    ).find((span) => span.textContent === "def");
    expect(keyword?.getAttribute("style") ?? "").toContain("--shiki-dark");
  });
  expect(loads).toBe(1);
});
