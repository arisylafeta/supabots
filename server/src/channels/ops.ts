import { isStarterTourAgent } from "@openbot/shared/starter-tour";
import { type AuditStore, recordAuditEvent } from "../audit";
import type { AuthenticatedActor as Actor } from "../auth/types";
import { parsePageLimit } from "../paging";
import type { UserPreferencesStore } from "../user-preferences";
import {
  channelDto,
  channelSummaryDto,
  parseChannelInput,
  parseTitleInput,
} from "./channel-input";
import {
  type ChannelStore,
  MAX_CHANNEL_PAGE,
  parseChannelSearchParams,
} from "./channel-types";
import { channelWorkDto } from "./working";

export type ChannelOpError = { readonly ok: false; readonly error: string };
export type ChannelOpOk<T> = { readonly ok: true; readonly data: T };

export async function listChannelsOp(
  store: ChannelStore,
  actor: Actor,
  searchParams: URLSearchParams,
  useSearch = false,
): Promise<
  | ChannelOpError
  | ChannelOpOk<{
      channels: Record<string, unknown>[];
      nextCursor: string | null;
    }>
> {
  const page = useSearch
    ? (() => {
        const parsed = parseChannelSearchParams(searchParams);
        return parsed.ok
          ? store.search(actor, parsed.value)
          : ({ error: parsed.error } as const);
      })()
    : (() => {
        const parsed = parsePageLimit(
          searchParams.get("limit"),
          MAX_CHANNEL_PAGE,
        );
        if (!parsed.ok) return { error: parsed.error } as const;
        const cursor = searchParams.get("cursor");
        return store.list(actor, {
          ...(cursor ? { cursor } : {}),
          ...(parsed.limit !== undefined ? { limit: parsed.limit } : {}),
        });
      })();
  if ("error" in page) return { ok: false, error: page.error };
  const resolved = await page;
  const work = await store.workIn(actor, resolved.channels);
  return {
    ok: true,
    data: {
      channels: resolved.channels.map((ch) =>
        channelSummaryDto(ch, work.get(ch.id) ?? []),
      ),
      nextCursor: resolved.nextCursor ?? null,
    },
  };
}

export async function createChannelOp(
  store: ChannelStore,
  actor: Actor,
  raw: unknown,
  preferences?: Pick<UserPreferencesStore, "claimStarterTour">,
): Promise<ChannelOpError | ChannelOpOk<Record<string, unknown>>> {
  const parsed = parseChannelInput(raw);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const channel =
    parsed.value.agentIds.length === 1
      ? await store.direct(actor, parsed.value.agentIds[0] as string)
      : await store.create(
          actor,
          parsed.value.agentIds,
          undefined,
          parsed.value.title !== undefined
            ? { title: parsed.value.title }
            : undefined,
        );
  if (
    preferences &&
    channel.agentIds.length === 1 &&
    isStarterTourAgent(channel.agentIds[0] ?? "")
  ) {
    await preferences.claimStarterTour(actor.id, channel.id).catch((error) => {
      console.error(
        JSON.stringify({
          type: "starter-tour-claim-failed",
          channelId: channel.id,
          error: String(error),
        }),
      );
    });
  }
  return { ok: true, data: channelDto(channel) };
}

export async function getChannelOp(
  store: ChannelStore,
  actor: Actor,
  channelId: string,
): Promise<Record<string, unknown> | null> {
  const channel = await store.get(actor, channelId);
  if (!channel) return null;
  const work = await store.workIn(actor, [channel]);
  return {
    ...channelDto(channel),
    work: (work.get(channel.id) ?? []).map(channelWorkDto),
  };
}

export async function patchChannelOp(
  store: ChannelStore,
  actor: Actor,
  channelId: string,
  body: Record<string, unknown> | null,
): Promise<
  ChannelOpError | ChannelOpOk<{ summary?: string | null; pinned?: boolean }>
> {
  if (!body) return { ok: false, error: "Send title or pinned to update." };
  const hasTitle = body.title !== undefined || body.name !== undefined;
  const hasPinned = body.pinned !== undefined;
  if (!hasTitle && !hasPinned) {
    return { ok: false, error: "Send title or pinned to update." };
  }
  let parsedTitle: string | null | undefined;
  if (hasTitle) {
    const parsed = parseTitleInput({
      title: body.title !== undefined ? body.title : body.name,
    });
    if (!parsed.ok) return { ok: false, error: parsed.error };
    parsedTitle = parsed.title;
  }
  if (hasPinned && typeof body.pinned !== "boolean") {
    return { ok: false, error: "Pinned must be true or false." };
  }
  const result: { summary?: string | null; pinned?: boolean } = {};
  if (hasTitle)
    result.summary = await store.rename(actor, channelId, parsedTitle ?? null);
  if (hasPinned && typeof body.pinned === "boolean") {
    await store.setPinned(actor, channelId, body.pinned);
    result.pinned = body.pinned;
  }
  return { ok: true, data: result };
}

export async function deleteChannelOp(
  store: ChannelStore,
  actor: Actor,
  channelId: string,
  discardFailedStart: boolean,
  auditStore?: AuditStore,
): Promise<void> {
  const deleted = await store.softDelete(actor, channelId, discardFailedStart);
  if (deleted !== false && auditStore) {
    await recordAuditEvent(auditStore, {
      eventType: "channel.deleted",
      targetType: "channel",
      targetId: channelId,
      actorUserId: actor.id,
      payload: { mechanism: "soft" },
    }).catch((error) => {
      console.error(
        JSON.stringify({
          type: "channel-audit-write-failed",
          eventType: "channel.deleted",
          channelId,
          error: String(error),
        }),
      );
    });
  }
}
