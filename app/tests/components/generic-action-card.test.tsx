import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { ActionCard as ActionCardModel } from "@openbot/shared/action-card";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { ActionCard } from "@/components/action-board/action-card";
import {
  GenericActionCard,
  isSafeActionCardUrl,
} from "@/components/action-board/cards/generic-action-card";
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

const NOW = "2026-12-26T22:00:00.000Z";

function makeCard(overrides: Partial<ActionCardModel> = {}): ActionCardModel {
  return {
    id: "card-generic-1",
    botId: "bot-ops",
    channelId: "ch-1",
    sourceKind: "tool",
    sourceRef: null,
    ref: "ACT-900",
    status: "needs_you",
    stopReason: "decision",
    kind: "briefing",
    headline: "Custom invoice review",
    summary: "Vendor submitted an updated quote.",
    rows: [],
    ctaLabel: "Approve invoice",
    createdAt: NOW,
    updatedAt: NOW,
    resolvedAt: null,
    resolution: null,
    ...overrides,
  };
}

describe("isSafeActionCardUrl", () => {
  test("accepts http and https URLs only", () => {
    expect(isSafeActionCardUrl("https://example.com/invoices/42")).toBe(true);
    expect(isSafeActionCardUrl("http://localhost:3000/check")).toBe(true);
  });

  test("rejects javascript:, data:, vbscript:, file:, and malformed URLs", () => {
    expect(isSafeActionCardUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeActionCardUrl("  JAVASCRIPT:alert(document.cookie)")).toBe(
      false,
    );
    expect(
      isSafeActionCardUrl("data:text/html,<script>alert(1)</script>"),
    ).toBe(false);
    expect(isSafeActionCardUrl("vbscript:msgbox(1)")).toBe(false);
    expect(isSafeActionCardUrl("file:///etc/passwd")).toBe(false);
    expect(isSafeActionCardUrl("//evil.example/path")).toBe(false);
    expect(isSafeActionCardUrl("not a url")).toBe(false);
    expect(isSafeActionCardUrl(null)).toBe(false);
  });
});

describe("GenericActionCard fallback", () => {
  test("escapes HTML payloads as inert plain text and blocks javascript:/data: links while allowing https:", () => {
    const xssPayload = '<img src=x onerror="alert(1)"><script>evil()</script>';
    const card = makeCard({
      rows: [
        { key: "Payload", lead: xssPayload },
        { key: "Bad JS Link", lead: "javascript:alert(1)" },
        { key: "Bad Data Link", lead: "data:text/html,<b>pwn</b>" },
        { key: "Safe Docs", lead: "https://supabots.dev/docs/security" },
      ],
    });

    const approved: string[] = [];
    const rejected: string[] = [];
    const view = render(
      <GenericActionCard
        card={card}
        fields={[
          {
            label: "Malicious href",
            value: "Click me",
            href: "javascript:void(0)",
          },
          {
            label: "Reference",
            value: "Security guide",
            href: "https://supabots.dev/guide",
          },
        ]}
        onApprove={() => approved.push(card.id)}
        onReject={() => rejected.push(card.id)}
      />,
    );

    // Zero injected DOM elements from HTML strings
    expect(view.container.querySelector("script")).toBeNull();
    expect(view.container.querySelector("img")).toBeNull();
    expect(view.container.textContent).toContain(xssPayload);

    // Only safe https: URLs become clickable anchors
    const anchors = Array.from(view.container.querySelectorAll("a"));
    expect(anchors.map((a) => a.getAttribute("href"))).toEqual([
      "https://supabots.dev/docs/security",
      "https://supabots.dev/guide",
    ]);
    for (const anchor of anchors) {
      expect(anchor.getAttribute("rel")).toBe("noopener noreferrer");
      expect(anchor.getAttribute("target")).toBe("_blank");
    }

    // Opaque in_oklab inner well styling matches Peer UI Designer spec
    const well = view.container.querySelector(
      '[data-slot="generic-action-card-well"]',
    );
    expect(well?.className).toContain("rounded-[8px]");
    expect(well?.className).toContain("border-[var(--glass-hairline)]");
    expect(well?.className).toContain(
      "bg-[color-mix(in_oklab,var(--foreground)_5%,var(--card))]",
    );

    // Borderless approve & dismiss buttons fire handlers cleanly
    const approveBtn = view.getByRole("button", { name: "Approve invoice" });
    expect(approveBtn.className).toContain("border-0");
    fireEvent.click(approveBtn);
    expect(approved).toEqual(["card-generic-1"]);

    const dismissBtn = view.getByRole("button", { name: "Dismiss" });
    expect(dismissBtn.className).toContain("border-0");
    fireEvent.click(dismissBtn);
    expect(rejected).toEqual(["card-generic-1"]);
  });

  test("ActionCard automatically falls back to GenericActionCard with quiet footer Dismiss for custom archetypes", () => {
    const resolved: Array<{ id: string; outcome: string }> = [];
    // Simulate a newly scaffolded archetype kind not yet mapped to a custom React card body
    const futureArchetypeCard = {
      ...makeCard({
        id: "card-future-1",
        headline: "Approve customs tariff",
        rows: [{ key: "HS Code", lead: "8504.40" }],
      }),
      kind: "customs_clearance" as unknown as ActionCardModel["kind"],
    };

    const view = render(
      <ActionCard
        bot={{ name: "TradeBot", avatarSeed: "trade" }}
        card={futureArchetypeCard}
        onResolve={(id, input) => resolved.push({ id, outcome: input.outcome })}
        onSteer={() => {}}
      />,
    );

    expect(
      view.container.querySelector('[data-slot="generic-action-card"]'),
    ).not.toBeNull();
    expect(view.getByText("8504.40")).toBeTruthy();

    // Quiet footer Dismiss button is rendered automatically on GenericActionCard fallback
    const footerDismiss = view.getByRole("button", {
      name: "Dismiss Approve customs tariff",
    });
    fireEvent.click(footerDismiss);
    expect(resolved).toEqual([{ id: "card-future-1", outcome: "rejected" }]);
  });
});
