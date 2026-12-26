import { connectorName, readToolName } from "@openbot/shared/tool-name";
import { useSyncExternalStore } from "react";
import type { BotChatMessage } from "@/lib/chat/types";
import { asText, REFUSAL_MARKER } from "@/lib/plugins/tool-result";

/**
 * What a task used and what it made, read from its unified `BotChatMessage[]` thread:
 * the web pages it read, the apps it looked in, and the changes it made in them.
 */

/** A page the task read. */
export type SourcePage = { kind: "page"; href: string; title?: string };
/** An app the task looked in. */
export type SourceApp = { kind: "app"; app: string };
export type Source = SourcePage | SourceApp;

/** Something the task made or changed, and where it can be opened when the app said. */
export type Output = { label: string; app?: string; href?: string };

export type ThreadWork = {
  sources: Source[];
  outputs: Output[];
  /** Whether it worked on the Bot's computer: a page opened in its browser. */
  usedComputer: boolean;
};

export const NO_THREAD_WORK: ThreadWork = {
  sources: [],
  outputs: [],
  usedComputer: false,
};

function firstLink(text: string): string | undefined {
  return text.match(/https?:\/\/[^\s"'<>)\]]+/)?.[0]?.replace(/[.,;]+$/, "");
}

function changedSomething(text: string): boolean {
  return (
    /^(?:Partly ran|Already done):/.test(text) ||
    (/^Ran:/.test(text) && !/^Ran: read only/.test(text))
  );
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function outputToText(output: unknown): string {
  if (typeof output === "string") return asText(output);
  if (output == null) return "";
  try {
    return asText(JSON.stringify(output));
  } catch {
    return String(output);
  }
}

function extractSearchResults(
  output: unknown,
): Array<{ url: string; title?: string }> {
  const obj =
    typeof output === "string"
      ? parseJsonObject(asText(output))
      : (() => {
          const record = asObject(output);
          if (Array.isArray(record.results)) return record;
          return parseJsonObject(outputToText(output));
        })();
  const results = obj?.results;
  if (!Array.isArray(results)) return [];
  const found: Array<{ url: string; title?: string }> = [];
  for (const item of results) {
    const entry = asObject(item);
    if (typeof entry.url === "string" && /^https?:\/\//.test(entry.url)) {
      found.push({
        url: entry.url,
        ...(typeof entry.title === "string" && entry.title.trim()
          ? { title: entry.title.trim() }
          : {}),
      });
    }
  }
  return found;
}

function toolNameOfPart(part: { type: string; toolName?: unknown }): string {
  if (part.type === "dynamic-tool" && typeof part.toolName === "string") {
    return part.toolName;
  }
  return part.type.startsWith("tool-")
    ? part.type.slice("tool-".length)
    : part.type;
}

/** The sources and outputs in a thread's messages, each once, in the order the task met them. */
export function threadWorkOf(messages: readonly BotChatMessage[]): ThreadWork {
  const sources: Source[] = [];
  const outputs: Output[] = [];
  const pages = new Set<string>();
  const apps = new Set<string>();
  const made = new Set<string>();
  let usedComputer = false;

  const addPage = (href: string | undefined, title?: string) => {
    if (!href || !/^https?:\/\//.test(href) || pages.has(href)) return;
    pages.add(href);
    sources.push({ kind: "page", href, ...(title ? { title } : {}) });
  };

  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const part of message.parts) {
      if (
        !(part.type.startsWith("tool-") || part.type === "dynamic-tool") ||
        !("state" in part) ||
        part.state !== "output-available"
      ) {
        continue;
      }

      const name = toolNameOfPart(part);
      const input = asObject("input" in part ? part.input : undefined);
      const rawOutput = "output" in part ? part.output : undefined;
      const answer = outputToText(rawOutput);
      if (
        answer.startsWith(REFUSAL_MARKER) ||
        answer.startsWith("[not shown]")
      ) {
        continue;
      }

      const lower = name.toLowerCase();
      if (
        lower.startsWith("computer_browser_") ||
        lower.startsWith("browser_")
      ) {
        usedComputer = true;
        const url =
          typeof input.url === "string" ? input.url : firstLink(answer);
        const title = typeof input.title === "string" ? input.title : undefined;
        addPage(url, title);
        continue;
      }

      if (
        lower.includes("web_search") ||
        lower.includes("web_fetch") ||
        lower.includes("fetch_url") ||
        lower.startsWith("mcp__parallel__")
      ) {
        const results = extractSearchResults(rawOutput);
        for (const found of results) {
          addPage(found.url, found.title);
        }
        if (results.length === 0) {
          const url =
            typeof input.url === "string" ? input.url : firstLink(answer);
          addPage(url);
        }
        continue;
      }

      const mcpParts = name.split("__");
      const rawServer =
        mcpParts.length >= 3 && mcpParts[0] === "mcp" ? mcpParts[1] : undefined;
      if (!rawServer) continue;
      const connector = connectorName(rawServer);
      if (!connector) continue;

      if (changedSomething(answer)) {
        const href = firstLink(answer);
        const label = readToolName(name, false).label || name;
        const detail =
          typeof input.title === "string" && input.title.trim()
            ? input.title.trim()
            : undefined;
        const key = href ?? `${connector}\n${label}\n${detail ?? ""}`;
        if (made.has(key)) continue;
        made.add(key);
        outputs.push({
          label: detail ? `${label} ${detail}` : label,
          app: connector,
          ...(href ? { href } : {}),
        });
      } else if (!apps.has(connector)) {
        apps.add(connector);
        sources.push({ kind: "app", app: connector });
      }
    }
  }

  return { sources, outputs, usedComputer };
}

/* The store: the transcript publishes each thread's work, the Details pane reads it. */
const work = new Map<string, ThreadWork>();
const listeners = new Set<() => void>();

function same(a: ThreadWork | undefined, b: ThreadWork): boolean {
  return a !== undefined && JSON.stringify(a) === JSON.stringify(b);
}

/** Say what a thread's task used and made, as its transcript reads it now. */
export function publishThreadWork(threadId: string, next: ThreadWork): void {
  if (same(work.get(threadId), next)) return;
  work.set(threadId, next);
  for (const listener of listeners) listener();
}

/** What a thread's task used and made, kept current while its transcript is drawn. */
export function useThreadWork(threadId: string | undefined): ThreadWork {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => (threadId ? (work.get(threadId) ?? NO_THREAD_WORK) : NO_THREAD_WORK),
  );
}
