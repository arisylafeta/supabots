import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { cleanup, render, waitFor } from "@testing-library/react";
import { MessageList } from "@/components/chat/message-list";
import type { BotChatMessage } from "@/lib/chat/types";
import { BotMarkdown, markdownPlugins } from "@/lib/markdown";
import { settleReactWork } from "./settle-react-work";

/**
 * Code a Bot writes is highlighted in the unified `MessageList` and `BotMarkdown` with a colour
 * for each theme so the `.dark` switch picks between them.
 */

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

const CODE = [
  "```python",
  "def greet(name):",
  '    return f"Hello, {name}!"',
  "```",
].join("\n");

/** The token `text` was drawn as, once the grammar has loaded. */
async function token(root: HTMLElement, text: string) {
  return waitFor(() => {
    const found = Array.from(
      root.querySelectorAll<HTMLElement>(
        '[data-streamdown="code-block-body"] code span',
      ),
    ).find((span) => span.textContent === text);
    expect(found?.getAttribute("style") ?? "").toContain("--shiki-dark");
    return found as HTMLElement;
  });
}

test("a reply's code block is highlighted for both themes in MessageList", async () => {
  const messages: BotChatMessage[] = [
    { id: "u1", role: "user", parts: [{ type: "text", text: "Write greet." }] },
    {
      id: "a1",
      role: "assistant",
      parts: [{ type: "text", text: `Here it is:\n\n${CODE}` }],
    },
  ];
  const view = render(
    <MessageList
      botName="Bot"
      botSeed="bot"
      isStreaming={false}
      messages={messages}
    />,
  );

  const keyword = await token(view.container, "def");
  const name = await token(view.container, "greet");
  const light = (span: HTMLElement) => span.style.getPropertyValue("--sdm-c");
  const dark = (span: HTMLElement) =>
    span.style.getPropertyValue("--shiki-dark");
  expect(light(keyword)).not.toBe(light(name));
  expect(dark(keyword)).not.toBe(dark(name));
  expect(keyword.className).toContain("dark:text-[var(--shiki-dark");
});

test("fenced code blocks omit noisy line numbers by default and mark unlabeled fences", async () => {
  const snippet = [
    "```",
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExampleKey ari@supabots",
    "```",
  ].join("\n");
  const messages: BotChatMessage[] = [
    {
      id: "u1",
      role: "user",
      parts: [{ type: "text", text: "Share the public key." }],
    },
    {
      id: "a1",
      role: "assistant",
      parts: [{ type: "text", text: `Here is the key:\n\n${snippet}` }],
    },
  ];
  const view = render(
    <MessageList
      botName="Bot"
      botSeed="bot"
      isStreaming={false}
      messages={messages}
    />,
  );

  const block = await waitFor(() => {
    const el = view.container.querySelector<HTMLElement>(
      '[data-streamdown="code-block"]',
    );
    expect(el).not.toBeNull();
    return el as HTMLElement;
  });

  expect(block.getAttribute("data-language")).toBe("");
  const header = block.querySelector('[data-streamdown="code-block-header"]');
  expect(header?.getAttribute("data-language")).toBe("");

  const code = block.querySelector('[data-streamdown="code-block-body"] code');
  expect(code?.className ?? "").not.toContain("counter-reset");
  const line = code?.querySelector(":scope > span");
  expect(line?.className ?? "").not.toContain("counter(line)");

  expect(
    block.querySelector('[data-streamdown="code-block-copy-button"]'),
  ).not.toBeNull();
});

test("BotMarkdown callers can still opt into line numbers explicitly", async () => {
  const view = render(
    <BotMarkdown lineNumbers plugins={markdownPlugins}>
      {CODE}
    </BotMarkdown>,
  );

  const code = await waitFor(() => {
    const el = view.container.querySelector<HTMLElement>(
      '[data-streamdown="code-block-body"] code',
    );
    expect(el).not.toBeNull();
    return el as HTMLElement;
  });
  expect(code.className).toContain("counter-reset");
});
