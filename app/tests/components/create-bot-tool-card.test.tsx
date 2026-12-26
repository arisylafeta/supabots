import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { cleanup, render } from "@testing-library/react";
import { parseCreateBotPart } from "@/components/chat/create-bot-tool-card";
import {
  isFoldableToolPart,
  ToolPartRenderer,
} from "@/components/chat/tool-part-renderer";
import type { ToolPartLike } from "@/components/chat/tool-part-types";
import { settleReactWork } from "../settle-react-work";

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

describe("create_bot ToolPartRenderer marquee card", () => {
  test("never folds create_bot into a background tool disclosure", () => {
    const part: ToolPartLike = {
      type: "tool-create_bot",
      toolCallId: "tc-bot-1",
      state: "output-available",
      output: {
        content: 'Created Bot "Atlas" (bot_atlas).',
        details: {
          kind: "bot_created",
          botId: "bot_atlas",
          name: "Atlas",
          title: "Supply Chain Lead",
          avatarSeed: "atlas-seed",
        },
      },
    };
    expect(isFoldableToolPart(part)).toBe(false);
  });

  test("renders live <BotAvatar>, name, role badge, description, and chat link from details.avatarDesign", () => {
    const part: ToolPartLike = {
      type: "tool-create_bot",
      toolCallId: "tc-bot-2",
      state: "output-available",
      input: {
        name: "Atlas",
        title: "Supply Chain Lead",
        roleDescription: "Tracks freight quotes and supplier milestones.",
      },
      output: {
        content: 'Created Bot "Atlas" (bot_atlas).',
        details: {
          kind: "bot_created",
          botId: "bot_atlas",
          name: "Atlas",
          title: "Supply Chain Lead",
          avatarSeed: "atlas-seed",
          avatarDesign: {
            shape: "hexagon",
            color: "mint",
            finish: "flat",
            eyewear: "round-glasses",
            topper: "antenna",
          },
        },
      },
    };

    const view = render(<ToolPartRenderer part={part} />);
    const card = view.container.querySelector(
      '[data-slot="create-bot-tool-card"]',
    );
    expect(card).not.toBeNull();
    expect(card?.getAttribute("data-state")).toBe("complete");
    expect(card?.getAttribute("data-bot-id")).toBe("bot_atlas");

    // Live SVG <BotAvatar> rendered inside the opaque avatar well
    const avatarSvg = view.container.querySelector(
      '[data-slot="create-bot-avatar-well"] svg[role="img"]',
    );
    expect(avatarSvg).not.toBeNull();
    expect(avatarSvg?.getAttribute("aria-label")).toBe("Atlas");

    expect(view.getByText("Atlas")).toBeTruthy();
    expect(view.getByText("Supply Chain Lead")).toBeTruthy();
    expect(
      view.getByText("Tracks freight quotes and supplier milestones."),
    ).toBeTruthy();

    const link = view.getByRole("link", { name: /Chat with Atlas/i });
    expect(link.getAttribute("href")).toBe("/channel/new?agent=bot_atlas");
  });

  test("renders running ToolLine while create_bot is streaming", () => {
    const part: ToolPartLike = {
      type: "tool-create_bot",
      toolCallId: "tc-bot-3",
      state: "input-available",
      input: { name: "Nova" },
    };

    const view = render(<ToolPartRenderer part={part} />);
    expect(view.getByText("Creating a Bot")).toBeTruthy();
    expect(view.getByText("Nova")).toBeTruthy();
  });

  test("renders an alert card when create_bot fails or is denied", () => {
    const view = render(
      <ToolPartRenderer
        part={{
          type: "tool-create_bot",
          toolCallId: "tc-bot-4",
          state: "output-error",
          errorText: "Bot quota exceeded.",
        }}
      />,
    );
    expect(view.getByRole("alert").textContent).toContain(
      "Bot quota exceeded.",
    );
  });

  test("unwraps JSON-stringified tool output cleanly", () => {
    const parsed = parseCreateBotPart({
      input: { roleDescription: "Handles QA triage." },
      output: JSON.stringify({
        details: {
          kind: "bot_created",
          botId: "bot_qa",
          name: "Sentinel",
          avatarSeed: "sentinel-1",
          avatarDesign: { shape: "cloud", color: "lilac", finish: "matte-3d" },
        },
      }),
    });
    expect(parsed).toEqual({
      botId: "bot_qa",
      name: "Sentinel",
      roleDescription: "Handles QA triage.",
      avatarSeed: "sentinel-1",
      avatarDesign: { shape: "cloud", color: "lilac", finish: "matte-3d" },
    });
  });
});
