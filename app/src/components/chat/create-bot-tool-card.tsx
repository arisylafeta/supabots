import { IconAlertTriangle, IconMessageCircle } from "@tabler/icons-react";
import {
  avatarFromSeed,
  BotAvatar,
  type EyewearId,
  type FinishId,
  type ShapeId,
  type TopperId,
} from "supabots-avatars";
import { ToolLine } from "@/components/channels/tool-line";
import { useThemeKey } from "@/components/states/use-theme-key";
import type { ToolPartLike } from "./tool-part-types";

export interface ParsedCreateBotResult {
  botId?: string;
  name: string;
  title?: string;
  roleDescription?: string;
  avatarSeed: string;
  avatarDesign?: {
    shape?: ShapeId;
    color?: string;
    finish?: FinishId;
    eyewear?: EyewearId;
    topper?: TopperId;
  };
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asTrimmedString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function unwrapToolOutput(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    const parsed = parseJsonObject(value);
    if (!parsed) return {};
    const nested = asObject(parsed.details);
    return Object.keys(nested).length > 0 ? nested : parsed;
  }
  const obj = asObject(value);
  if (Object.keys(obj).length === 0) return {};

  const details = asObject(obj.details);
  if (Object.keys(details).length > 0) {
    return details;
  }

  if (typeof obj.raw === "string") {
    const parsed = parseJsonObject(obj.raw);
    if (parsed) {
      const nested = asObject(parsed.details);
      return Object.keys(nested).length > 0 ? nested : parsed;
    }
  }

  if (Array.isArray(obj.content)) {
    for (const item of obj.content) {
      const entry = asObject(item);
      if (entry.type === "text" && typeof entry.text === "string") {
        const parsed = parseJsonObject(entry.text);
        if (parsed) {
          const nested = asObject(parsed.details);
          return Object.keys(nested).length > 0 ? nested : parsed;
        }
      }
    }
  }

  return obj;
}

const VALID_SHAPES = new Set<ShapeId>([
  "squircle",
  "dome",
  "hexagon",
  "diamond",
  "cloud",
  "circle",
  "galet",
  "triangle",
  "goutte",
  "capsule",
  "star",
  "clover",
  "x-mark",
  "candle",
  "cercle",
  "hexagone",
  "nuage",
]);
const VALID_FINISHES = new Set<FinishId>(["flat", "matte-3d"]);
const VALID_EYEWEAR = new Set<EyewearId>([
  "none",
  "shades",
  "round-glasses",
  "square-glasses",
  "visor",
  "dollar-glasses",
]);
const VALID_TOPPERS = new Set<TopperId>([
  "none",
  "beanie",
  "crown",
  "halo",
  "sprout",
  "headphones",
  "tuft",
  "antenna",
  "santa-hat",
]);

function parseAvatarDesign(
  raw: unknown,
): ParsedCreateBotResult["avatarDesign"] | undefined {
  const obj = asObject(raw);
  if (Object.keys(obj).length === 0) return undefined;
  const shape =
    typeof obj.shape === "string" && VALID_SHAPES.has(obj.shape as ShapeId)
      ? (obj.shape as ShapeId)
      : undefined;
  const color = asTrimmedString(obj.color);
  const finish =
    typeof obj.finish === "string" && VALID_FINISHES.has(obj.finish as FinishId)
      ? (obj.finish as FinishId)
      : undefined;
  const eyewear =
    typeof obj.eyewear === "string" &&
    VALID_EYEWEAR.has(obj.eyewear as EyewearId)
      ? (obj.eyewear as EyewearId)
      : undefined;
  const topper =
    typeof obj.topper === "string" && VALID_TOPPERS.has(obj.topper as TopperId)
      ? (obj.topper as TopperId)
      : undefined;

  if (!shape && !color && !finish && !eyewear && !topper) return undefined;
  return {
    ...(shape ? { shape } : {}),
    ...(color ? { color } : {}),
    ...(finish ? { finish } : {}),
    ...(eyewear ? { eyewear } : {}),
    ...(topper ? { topper } : {}),
  };
}

export function parseCreateBotPart(
  part: Pick<ToolPartLike, "input" | "output">,
): ParsedCreateBotResult | null {
  const input = asObject(part.input);
  const output = unwrapToolOutput(part.output);

  if (output.ok === false) return null;

  const botId = asTrimmedString(output.botId) ?? asTrimmedString(output.id);
  const name = asTrimmedString(output.name) ?? asTrimmedString(input.name);
  if (!name) return null;

  const title = asTrimmedString(output.title) ?? asTrimmedString(input.title);
  const roleDescription =
    asTrimmedString(output.roleDescription) ??
    asTrimmedString(input.roleDescription);
  const avatarSeed =
    asTrimmedString(output.avatarSeed) ?? botId ?? name.toLowerCase();
  const avatarDesign =
    parseAvatarDesign(output.avatarDesign) ??
    parseAvatarDesign(input.avatarDesign);

  return {
    ...(botId ? { botId } : {}),
    name,
    ...(title && title !== name ? { title } : {}),
    ...(roleDescription ? { roleDescription } : {}),
    avatarSeed,
    ...(avatarDesign ? { avatarDesign } : {}),
  };
}

/**
 * Inline marquee card for `create_bot` tool calls.
 *
 * Renders the newly created Bot with a live animated `<BotAvatar>` from `supabots-avatars`
 * inside a Two-Surface Law Surface B card with opaque `in_oklab` avatar well and borderless action.
 */
export function CreateBotToolCard({ part }: { part: ToolPartLike }) {
  const theme = useThemeKey();
  const input = asObject(part.input);
  const inputName = asTrimmedString(input.name);

  if (part.state === "input-streaming" || part.state === "input-available") {
    return <ToolLine detail={inputName} label="Creating a Bot" running />;
  }

  if (part.state === "output-error" || part.state === "output-denied") {
    const message =
      part.state === "output-denied"
        ? "Creating the Bot was cancelled."
        : part.errorText?.trim() || "Couldn't create the Bot.";
    return (
      <div
        className="my-2 flex w-full max-w-md items-start gap-2.5 rounded-[16px] border border-destructive/30 bg-destructive/[0.06] px-3.5 py-3 text-destructive"
        data-slot="create-bot-tool-card"
        data-state="error"
        role="alert"
      >
        <IconAlertTriangle
          aria-hidden
          className="mt-0.5 size-4 shrink-0"
          stroke={1.75}
        />
        <p className="min-w-0 text-[13px] leading-5">{message}</p>
      </div>
    );
  }

  const parsed = parseCreateBotPart(part);
  if (!parsed) {
    return (
      <ToolLine detail={inputName} failed label="Couldn't create the Bot" />
    );
  }

  const derived = avatarFromSeed(parsed.avatarSeed);
  const design = parsed.avatarDesign;
  const chatHref = parsed.botId
    ? `/channel/new?agent=${encodeURIComponent(parsed.botId)}`
    : undefined;

  return (
    <article
      aria-label={`Created Bot ${parsed.name}`}
      className="my-2 flex w-full max-w-md items-start gap-3.5 rounded-[16px] border border-[var(--glass-hairline)] bg-card/[0.97] p-3.5 shadow-sm"
      data-bot-id={parsed.botId}
      data-slot="create-bot-tool-card"
      data-state="complete"
    >
      <div
        className="flex size-16 shrink-0 items-center justify-center rounded-[12px] border border-[var(--glass-hairline)] bg-[color-mix(in_oklab,var(--foreground)_5%,var(--card))]"
        data-slot="create-bot-avatar-well"
      >
        <BotAvatar
          agentStatus="idle"
          aria-label={parsed.name}
          className="size-14 overflow-visible"
          color={design?.color ?? derived.color}
          expression={derived.expression}
          eyewear={design?.eyewear ?? derived.eyewear}
          faceStyle={derived.faceStyle}
          finish={design?.finish ?? "flat"}
          follow
          shape={design?.shape ?? derived.shape}
          size={56}
          theme={theme}
          topper={design?.topper ?? derived.topper}
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <h4 className="m-0 truncate font-semibold text-[14px] text-foreground leading-snug tracking-[-0.01em]">
            {parsed.name}
          </h4>
          {parsed.title ? (
            <span className="inline-flex max-w-full shrink-0 items-center truncate rounded-full border-0 bg-[color-mix(in_oklab,var(--foreground)_7%,var(--card))] px-2 py-0.5 font-medium text-[11px] text-muted-foreground leading-none">
              {parsed.title}
            </span>
          ) : null}
        </div>

        {parsed.roleDescription ? (
          <p className="m-0 line-clamp-2 text-[12.5px] text-muted-foreground leading-[1.45]">
            {parsed.roleDescription}
          </p>
        ) : null}

        {chatHref ? (
          <div className="pt-0.5">
            <a
              className="inline-flex h-7 items-center gap-1.5 rounded-full border-0 bg-foreground/[0.06] px-2.5 font-medium text-[12px] text-foreground no-underline transition-colors hover:bg-foreground/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] max-md:min-h-11"
              href={chatHref}
            >
              <IconMessageCircle
                aria-hidden
                className="size-3.5"
                stroke={1.75}
              />
              <span>Chat with {parsed.name}</span>
            </a>
          </div>
        ) : null}
      </div>
    </article>
  );
}
