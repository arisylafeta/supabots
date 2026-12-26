import { describe, expect, test } from "bun:test";
import { cva } from "@/lib/cva";
import { clsx } from "@/lib/utils";

describe("clsx and cva replacements", () => {
  test("clsx joins strings, numbers, arrays, and truthy object keys", () => {
    expect(
      clsx("a", false, null, undefined, 0, ["b", { c: true, d: false }], "e"),
    ).toBe("a b c e");
  });

  test("cva resolves variants, defaultVariants, compoundVariants, and overrides", () => {
    const badge = cva("base", {
      variants: {
        tone: { neutral: "bg-muted", accent: "bg-primary" },
        dense: { true: "px-1", false: "px-2" },
      },
      compoundVariants: [
        { tone: "accent", dense: true, class: "font-semibold" },
      ],
      defaultVariants: { tone: "neutral", dense: false },
    });

    expect(badge()).toBe("base bg-muted px-2");
    expect(badge({ tone: "accent", dense: true, className: "extra" })).toBe(
      "base bg-primary px-1 font-semibold extra",
    );
    expect(badge({ tone: null })).toBe("base px-2");
  });
});
