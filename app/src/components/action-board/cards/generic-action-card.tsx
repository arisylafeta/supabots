import type { ActionCard } from "@openbot/shared/action-card";
import { IconExternalLink } from "@tabler/icons-react";
import { cn } from "@/lib/utils";

export interface GenericActionCardProps {
  card: ActionCard;
  resolving?: boolean;
  approveLabel?: string;
  rejectLabel?: string;
  openLabel?: string;
  onApprove?: () => void;
  onReject?: () => void;
  onOpen?: () => void;
  /** Optional extra structured fields supplied by newly scaffolded archetypes. */
  fields?: ReadonlyArray<{
    label: string;
    value: string;
    href?: string;
    tone?: "neutral" | "good" | "warn" | "danger";
  }>;
}

/**
 * Strictly allows only `http:` and `https:` URLs for clickable links inside generic action cards.
 * Rejects `javascript:`, `data:`, `vbscript:`, `file:`, protocol-relative, and malformed URLs.
 */
export function isSafeActionCardUrl(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

interface GenericFieldRow {
  key: string;
  label: string;
  value: string;
  href?: string;
  tone?: "neutral" | "good" | "warn" | "danger";
}

function collectSafeFields(
  card: ActionCard,
  extraFields?: GenericActionCardProps["fields"],
): GenericFieldRow[] {
  const rows: GenericFieldRow[] = [];

  if (card.recipientLabel?.trim()) {
    rows.push({
      key: "recipient",
      label: "Recipient",
      value: card.recipientLabel.trim(),
    });
  }

  for (const row of card.rows.slice(0, 6)) {
    const trimmedLead = row.lead.trim();
    const safeHref = isSafeActionCardUrl(trimmedLead) ? trimmedLead : undefined;
    rows.push({
      key: `row-${row.key}`,
      label: row.key,
      value: row.lead,
      ...(safeHref ? { href: safeHref } : {}),
      ...(row.tone ? { tone: row.tone } : {}),
    });
  }

  for (const field of extraFields ?? []) {
    const safeHref = isSafeActionCardUrl(field.href)
      ? field.href.trim()
      : isSafeActionCardUrl(field.value)
        ? field.value.trim()
        : undefined;
    rows.push({
      key: `field-${field.label}`,
      label: field.label,
      value: field.value,
      ...(safeHref ? { href: safeHref } : {}),
      ...(field.tone ? { tone: field.tone } : {}),
    });
  }

  return rows;
}

function extractPreviewSummary(card: ActionCard): string | null {
  const preview = card.preview;
  if (!preview) return null;
  switch (preview.type) {
    case "draft":
      return preview.body;
    case "command":
      return preview.command;
    case "error":
      return preview.summary;
    case "artifact":
      return preview.summary ?? preview.title;
    case "steps":
      return preview.note ?? preview.steps.map((s) => s.title).join(" · ");
    case "diff":
      return preview.branch
        ? `${preview.branch} (${preview.filesChanged} ${preview.filesChanged === 1 ? "file" : "files"})`
        : null;
    case "browser_control":
      return preview.reason;
    case "choices":
      return preview.options.map((o) => o.title).join(" · ");
    case "questions":
      return preview.items.map((q) => q.prompt).join(" · ");
    case "media":
      return preview.items[0]?.caption ?? preview.items[0]?.alt ?? null;
    default:
      return null;
  }
}

/**
 * Safe, zero-HTML fallback body for any registered `shared/action-cards` archetype that does not
 * ship a custom React body yet.
 *
 * Security invariants:
 * - Zero `dangerouslySetInnerHTML`: every field is rendered strictly as escaped React text nodes.
 * - Links are validated via `isSafeActionCardUrl` (`http:` / `https:` only); `javascript:` /
 *   `data:` URLs are never rendered as clickable `href`s and degrade to inert plain text.
 * - Matches the Two-Surface Law Surface B opaque `in_oklab` inner well and borderless buttons.
 */
export function GenericActionCard({
  card,
  resolving = false,
  approveLabel,
  rejectLabel = "Dismiss",
  openLabel = "Open",
  onApprove,
  onReject,
  onOpen,
  fields,
}: GenericActionCardProps) {
  const safeFields = collectSafeFields(card, fields);
  const previewText = extractPreviewSummary(card);
  const fallbackSummary =
    !previewText && safeFields.length === 0 && card.summary?.trim()
      ? card.summary.trim()
      : null;

  const resolvedApproveLabel =
    approveLabel ??
    (card.ctaLabel && card.ctaLabel !== "Slide to confirm"
      ? card.ctaLabel
      : "Approve");

  const showActions = Boolean(onApprove || onReject || onOpen);

  return (
    <div className="flex flex-col gap-2.5" data-slot="generic-action-card">
      {previewText || fallbackSummary || safeFields.length > 0 ? (
        <div
          className="flex flex-col gap-2 rounded-[8px] border border-[var(--glass-hairline)] bg-[color-mix(in_oklab,var(--foreground)_5%,var(--card))] p-2.5"
          data-slot="generic-action-card-well"
        >
          {previewText ? (
            <p className="m-0 line-clamp-4 whitespace-pre-wrap break-words text-[12px] text-foreground/90 leading-[1.45]">
              {previewText}
            </p>
          ) : null}

          {fallbackSummary ? (
            <p className="m-0 line-clamp-4 whitespace-pre-wrap break-words text-[12px] text-muted-foreground leading-[1.45]">
              {fallbackSummary}
            </p>
          ) : null}

          {safeFields.length > 0 ? (
            <dl className="m-0 flex flex-col gap-1">
              {safeFields.map((field) => (
                <div
                  className="flex items-baseline justify-between gap-2 text-[12px]"
                  key={field.key}
                >
                  <dt className="shrink-0 text-[11.5px] text-muted-foreground">
                    {field.label}
                  </dt>
                  <dd className="m-0 min-w-0 break-words text-right">
                    {field.href ? (
                      <a
                        className="inline-flex max-w-full items-center gap-1 break-all font-mono text-[11.5px] text-foreground underline decoration-foreground/30 underline-offset-2 hover:decoration-foreground"
                        href={field.href}
                        rel="noopener noreferrer"
                        target="_blank"
                      >
                        <span className="truncate">{field.value}</span>
                        <IconExternalLink
                          aria-hidden
                          className="size-3 shrink-0"
                          stroke={1.75}
                        />
                      </a>
                    ) : (
                      <span
                        className={cn(
                          "font-mono text-[11.5px] tabular-nums",
                          field.tone === "good" &&
                            "font-medium text-emerald-700 dark:text-emerald-400",
                          field.tone === "warn" &&
                            "font-medium text-amber-700 dark:text-amber-400",
                          field.tone === "danger" &&
                            "font-medium text-destructive",
                          (!field.tone || field.tone === "neutral") &&
                            "text-foreground",
                        )}
                      >
                        {field.value}
                      </span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
      ) : null}

      {showActions ? (
        <div className="flex flex-wrap items-center gap-2">
          {onApprove ? (
            <button
              className="inline-flex h-8 cursor-pointer items-center justify-center rounded-full border-0 bg-primary px-3.5 font-medium text-[12px] text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:pointer-events-none disabled:opacity-50 max-md:min-h-11"
              disabled={resolving}
              onClick={onApprove}
              type="button"
            >
              {resolvedApproveLabel}
            </button>
          ) : null}

          {onOpen ? (
            <button
              className="inline-flex h-8 cursor-pointer items-center justify-center rounded-full border-0 bg-foreground/[0.06] px-3 font-medium text-[12px] text-foreground transition-colors hover:bg-foreground/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:pointer-events-none disabled:opacity-50 max-md:min-h-11"
              disabled={resolving}
              onClick={onOpen}
              type="button"
            >
              {openLabel}
            </button>
          ) : null}

          {onReject ? (
            <button
              className="inline-flex h-8 cursor-pointer items-center justify-center rounded-full border-0 bg-foreground/[0.06] px-3 font-medium text-[12px] text-foreground transition-colors hover:bg-foreground/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:pointer-events-none disabled:opacity-50 max-md:min-h-11"
              disabled={resolving}
              onClick={onReject}
              type="button"
            >
              {rejectLabel}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
