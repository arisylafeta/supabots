import type { Context, MiddlewareHandler } from "hono";
import { Hono } from "hono";
import type { AuditStore } from "../audit";
import type { AppVariables } from "../auth/guards";
import type { UserPreferencesStore } from "../user-preferences";
import {
  isChannelInputObject,
  mapStoreError,
  parseActivityInput,
  parseTitleInput,
} from "./channel-input";
import type { ChannelStore } from "./channel-types";
import type { ChannelEventHub } from "./events";
import {
  createChannelOp,
  deleteChannelOp,
  getChannelOp,
  listChannelsOp,
  patchChannelOp,
} from "./ops";
import { upgradeWebSocket } from "./socket";

export {
  MAX_CHOSEN_TITLE_GRAPHEMES,
  parseActivityInput,
  parseChannelInput,
  parseTitleInput,
} from "./channel-input";
export {
  conversationCalled,
  conversationName,
  ROSTER_ORDER,
} from "./channel-roster";
export { createChannelStore } from "./channel-store";
export {
  type AgentChannel,
  type ChannelActivity,
  ChannelNotFoundError,
  ChannelNotOwnerError,
  ChannelPackageOwnedError,
  type ChannelPage,
  type ChannelQuery,
  ChannelSearchInputError,
  type ChannelSearchQuery,
  type ChannelStore,
  type ChannelSummary,
  channelSearchProblem,
  decodeChannelCursor,
  decodeChannelSearchCursor,
  deduplicateDirectChannels,
  encodeChannelCursor,
  encodeChannelSearchCursor,
  likeLiteral,
  MAX_PREVIEW_GRAPHEMES,
  MAX_SEARCH_CODE_POINTS,
  MAX_SEARCH_PAGE,
  MIN_SEARCH_CODE_POINTS,
  normalizeChannelSearch,
  parseChannelSearchParams,
  previewFromGroupMessage,
  previewFromParts,
  SEARCH_CONTROL_ERROR,
  SEARCH_CURSOR_ERROR,
  SEARCH_TOO_LONG_ERROR,
  SEARCH_TOO_SHORT_ERROR,
  truncatePreview,
} from "./channel-types";

export function createChannelRoutes(
  store: ChannelStore,
  requireUser: MiddlewareHandler<{ Variables: AppVariables }>,
  events?: ChannelEventHub,
  auditStore?: AuditStore,
  preferences?: Pick<UserPreferencesStore, "claimStarterTour">,
) {
  const routes = new Hono<{ Variables: AppVariables }>();
  const wrap =
    (fn: (c: Context<{ Variables: AppVariables }>) => Promise<Response>) =>
    async (c: Context<{ Variables: AppVariables }>) => {
      try {
        return await fn(c);
      } catch (error) {
        return mapStoreError(c, error);
      }
    };

  if (events) {
    routes.get(
      "/events",
      requireUser,
      upgradeWebSocket((c) => {
        const { id: userId } = c.var.actor;
        let detach = () => {};
        return {
          onOpen: (_event, ws) => {
            detach = events.register(userId, (payload) => ws.send(payload));
          },
          onClose: () => detach(),
          onError: () => detach(),
        };
      }),
    );
  }

  routes.post(
    "/",
    requireUser,
    wrap(async (c) => {
      const res = await createChannelOp(
        store,
        c.var.actor,
        await c.req.json().catch(() => null),
        preferences,
      );
      return res.ok
        ? c.json({ channel: res.data }, 201)
        : c.json({ error: res.error }, 400);
    }),
  );

  routes.get(
    "/",
    requireUser,
    wrap(async (c) => {
      const res = await listChannelsOp(
        store,
        c.var.actor,
        new URL(c.req.url).searchParams,
        false,
      );
      return res.ok ? c.json(res.data) : c.json({ error: res.error }, 400);
    }),
  );

  routes.get(
    "/search",
    requireUser,
    wrap(async (c) => {
      const res = await listChannelsOp(
        store,
        c.var.actor,
        new URL(c.req.url).searchParams,
        true,
      );
      return res.ok ? c.json(res.data) : c.json({ error: res.error }, 400);
    }),
  );

  routes.post(
    "/:channelId/activity",
    requireUser,
    wrap(async (c) => {
      const parsed = parseActivityInput(await c.req.json().catch(() => null));
      if (!parsed.ok) return c.json({ error: parsed.error }, 400);
      const id = c.req.param("channelId") ?? "";
      if (!id.trim())
        return c.json({ error: "A channel id is required." }, 400);
      await store.recordActivity(c.var.actor, id, parsed.value);
      return c.body(null, 204);
    }),
  );

  routes.post(
    "/:channelId/busy",
    requireUser,
    wrap(async (c) => {
      const body = (await c.req.json().catch(() => null)) as {
        busy?: unknown;
      } | null;
      if (typeof body?.busy !== "boolean") {
        return c.json({ error: "busy must be true or false" }, 400);
      }
      const id = c.req.param("channelId") ?? "";
      if (!id.trim())
        return c.json({ error: "A channel id is required." }, 400);
      await store.signalChannelBusy(c.var.actor, id, body.busy);
      return c.body(null, 204);
    }),
  );

  routes.put(
    "/:channelId/pin",
    requireUser,
    wrap(async (c) => {
      const body = await c.req.json().catch(() => null);
      if (!isChannelInputObject(body)) {
        return c.json({ error: "Pin input must be a JSON object." }, 400);
      }
      const { pinned } = body as { pinned?: unknown };
      if (typeof pinned !== "boolean") {
        return c.json({ error: "Pinned must be true or false." }, 400);
      }
      await store.setPinned(
        c.var.actor,
        c.req.param("channelId") ?? "",
        pinned,
      );
      return c.json({ pinned });
    }),
  );

  routes.put(
    "/:channelId/title",
    requireUser,
    wrap(async (c) => {
      const parsed = parseTitleInput(await c.req.json().catch(() => null));
      if (!parsed.ok) return c.json({ error: parsed.error }, 400);
      const summary = await store.rename(
        c.var.actor,
        c.req.param("channelId") ?? "",
        parsed.title,
      );
      return c.json({ summary });
    }),
  );

  routes.patch(
    "/:channelId",
    requireUser,
    wrap(async (c) => {
      const raw = await c.req.json().catch(() => null);
      const res = await patchChannelOp(
        store,
        c.var.actor,
        c.req.param("channelId") ?? "",
        isChannelInputObject(raw) ? raw : null,
      );
      return res.ok ? c.json(res.data) : c.json({ error: res.error }, 400);
    }),
  );

  routes.put(
    "/:channelId/read",
    requireUser,
    wrap(async (c) => {
      await store.markRead(c.var.actor, c.req.param("channelId") ?? "");
      return c.body(null, 204);
    }),
  );

  routes.delete(
    "/:channelId",
    requireUser,
    wrap(async (c) => {
      await deleteChannelOp(
        store,
        c.var.actor,
        c.req.param("channelId") ?? "",
        c.req.query("discardFailedStart") === "true",
        auditStore,
      );
      return c.body(null, 204);
    }),
  );

  routes.get(
    "/:channelId",
    requireUser,
    wrap(async (c) => {
      const ch = await getChannelOp(
        store,
        c.var.actor,
        c.req.param("channelId") ?? "",
      );
      return ch
        ? c.json({ channel: ch })
        : c.json({ error: "Couldn't find that conversation." }, 404);
    }),
  );

  return routes;
}
