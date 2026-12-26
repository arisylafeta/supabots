import type { QueryClient } from "@tanstack/react-query";
import { deleteBotGrant, replaceBotGrant } from "@/lib/api/domains/bot-grants";
import { invMut, once } from "@/lib/api/every-page";
import { organizationId } from "@/lib/api/request";
import { ClientError } from "@/lib/client";
import type { SharedUseApproval } from "./shared-use";
import { pluginKeys } from "./types";

/**
 * Grant and cache-invalidation mutations for plugins (MCP servers, skills, and Bots).
 */

/** Which kinds of plugin a grant can be about. */
export type PluginKind = "mcp" | "skill";

/**
 * Refetch everything the plugin screens read.
 *
 * Used in `onSettled` (never `onSuccess`) across plugin writes because non-atomic server writes can
 * persist state even when a follow-up step refuses.
 */
export function invalidatePlugins(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: pluginKeys.all });
}

/**
 * A grant's address in the API: `action:<app id>:<action name>` for an app's action (its ref is
 * `<app id>/<action name>`), `skill:<slug>`, or `bot:<Bot id>`.
 */
export function grantIdOf(kind: PluginKind | "bot", ref: string): string {
  if (kind === "skill") return `skill:${ref}`;
  if (kind === "bot") return `bot:${ref}`;
  const slash = ref.indexOf("/");
  return slash < 0
    ? `action:${ref}:`
    : `action:${ref.slice(0, slash)}:${ref.slice(slash + 1)}`;
}

const FALLBACK = "Couldn't change that Bot.";

/**
 * Grant one plugin to one Bot, and refetch nothing (for batched grants).
 */
export const grantPlugin = (v: {
  kind: PluginKind | "bot";
  ref: string;
  agentId: string;
  approval?: SharedUseApproval;
}): Promise<unknown> =>
  replaceBotGrant(
    organizationId(),
    v.agentId,
    grantIdOf(v.kind, v.ref),
    once(),
    v.approval ? { approval: v.approval } : {},
    { fallback: FALLBACK },
  );

/**
 * Take one thing from a Bot. A Bot that doesn't have it is already without it, so that answer is the
 * write done, as it always was here.
 */
export async function revokePlugin(v: {
  kind: PluginKind | "bot";
  ref: string;
  agentId: string;
}): Promise<void> {
  try {
    await deleteBotGrant(
      organizationId(),
      v.agentId,
      grantIdOf(v.kind, v.ref),
      once(),
      { fallback: FALLBACK },
    );
  } catch (error) {
    if (error instanceof ClientError && error.code === "BOT_GRANT_NOT_FOUND")
      return;
    throw error;
  }
}

/**
 * Whether one Bot carries one plugin.
 */
export const setPluginGrantMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [pluginKeys.all],
    async (v: {
      kind: PluginKind;
      ref: string;
      agentId: string;
      granted: boolean;
    }) => {
      await (v.granted ? grantPlugin(v) : revokePlugin(v));
    },
    "settled",
  );
