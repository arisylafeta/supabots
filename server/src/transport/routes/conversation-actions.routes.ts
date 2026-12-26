import { z } from "zod";
import {
  mapStoreError,
  parseActivityInput,
} from "../../channels/channel-input";
import type { ChannelStore } from "../../channels/channel-types";
import * as O from "../org";

const r1 = O.tagOp("Conversations");
const r2 = O.tagOp("Reactions");

const reactionsQuery = z.object({ threadId: z.string() });

export interface ConversationActionsRouteDeps {
  channelStore?: ChannelStore;
}

/** Org-scoped conversation state actions & reactions routes (5 chained routes). */
export function createConversationActionsRoutes(
  deps: ConversationActionsRouteDeps,
) {
  const run = async (
    c: O.OrgContext,
    fn: (store: ChannelStore, id: string) => Promise<Response>,
  ) => {
    if (!deps.channelStore) {
      return O.problem(c, 404, "Couldn't find that conversation.");
    }
    try {
      return await fn(deps.channelStore, c.req.param("conversationId") ?? "");
    } catch (error) {
      return O.toProblemResponse(c, mapStoreError(c, error));
    }
  };

  return O.orgFactory
    .createApp()
    .post(
      "/conversations/:conversationId/mark-read",
      r1("markConversationRead", 204),
      (c) =>
        run(c, async (store, id) => {
          await store.markRead(c.var.actor, id);
          return c.body(null, 204);
        }),
    )
    .post(
      "/conversations/:conversationId/activity",
      r1("recordConversationActivity", 204),
      (c) =>
        run(c, async (store, id) => {
          const body = await O.readJsonObject(c);
          if (!body)
            return O.problem(c, 400, "Activity payload must be a JSON object.");
          const parsed = parseActivityInput({
            text: body.text,
            agentId: body.botId !== undefined ? body.botId : body.agentId,
            at: body.at,
          });
          if (!parsed.ok) return O.problem(c, 400, parsed.error);
          if (!id.trim()) return O.problem(c, 400, "A channel id is required.");
          await store.recordActivity(c.var.actor, id, parsed.value);
          return c.body(null, 204);
        }),
    )
    .post(
      "/conversations/:conversationId/signal-busy",
      r1("signalConversationBusy", 204),
      (c) =>
        run(c, async (store, id) => {
          const body = await O.readJsonObject(c);
          if (typeof body?.busy !== "boolean") {
            return O.problem(c, 400, "busy must be true or false");
          }
          if (!id.trim()) return O.problem(c, 400, "A channel id is required.");
          await store.signalChannelBusy(c.var.actor, id, body.busy);
          return c.body(null, 204);
        }),
    )
    .post(
      "/conversations/:conversationId/join-tokens",
      r1("createConversationJoinToken"),
      (c) =>
        O.problem(
          c,
          501,
          "Conversation join tokens are not used in embedded-threads mode.",
          { code: "join_tokens_unavailable" },
        ),
    )
    .get(
      "/reactions",
      r2("listReactions", {
        querySchema: reactionsQuery,
      }),
      (c) => c.json({ reactions: [], nextCursor: null }, 200),
    );
}

export type ConversationActionsRoutes = ReturnType<
  typeof createConversationActionsRoutes
>;
