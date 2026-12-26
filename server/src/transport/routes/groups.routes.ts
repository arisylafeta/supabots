import { z } from "zod";
import {
  type GroupConversations,
  GroupNotFoundError,
  GroupRefusedError,
} from "../../channels/group";
import * as O from "../org";

const route = O.tagOp("Conversations");

const listMessagesQuery = z.object({ botId: z.string().optional() });

export interface GroupsTransportRouteDeps {
  coworker?: { groups?: GroupConversations };
}

/** Group conversation members & messages routes (5 chained routes). Wraps `channels/group.ts`. */
export function createGroupsTransportRoutes(deps: GroupsTransportRouteDeps) {
  const groups = deps.coworker?.groups;

  async function run<R, M>(
    c: O.OrgContext,
    fn: (g: GroupConversations) => Promise<R>,
    onMissing: () => M,
  ) {
    if (!groups) return onMissing();
    try {
      return await fn(groups);
    } catch (error) {
      if (error instanceof GroupNotFoundError)
        return O.problem(c, 404, error.message);
      if (error instanceof GroupRefusedError || error instanceof z.ZodError) {
        return O.problem(c, 400, error.message);
      }
      throw error;
    }
  }

  const notFound = (c: O.OrgContext) =>
    O.problem(c, 404, "That group conversation was not found.");
  const unconfigured = (c: O.OrgContext) =>
    O.problem(c, 503, "Group conversations are not configured.");

  return O.orgFactory
    .createApp()
    .get(
      "/conversations/:conversationId/members",
      route("listConversationMembers"),
      (c) =>
        run(
          c,
          async (g) => {
            const data = await g.list(
              c.var.actor.id,
              c.req.param("conversationId"),
            );
            const members = [
              ...(data.bots ?? []).map((b) => ({
                kind: "bot" as const,
                id: b.id,
                name: b.name,
              })),
              ...(data.people ?? []).map((p) => ({
                kind: "person" as const,
                id: p.userId,
                name: p.name ?? null,
                email: p.email,
                creator: Boolean(p.creator),
              })),
            ];
            return c.json({ members, nextCursor: null }, 200);
          },
          () => notFound(c),
        ),
    )
    .post(
      "/conversations/:conversationId/members",
      route("addConversationMember", 201),
      (c) =>
        run(
          c,
          async (g) => {
            const added = await g.addMember(
              c.var.actor.id,
              c.req.param("conversationId"),
              await O.readJsonObject(c),
            );
            return c.json({ personId: added.userId }, 201);
          },
          () => unconfigured(c),
        ),
    )
    .delete(
      "/conversations/:conversationId/members/:memberId",
      route("removeConversationMember", 204),
      (c) =>
        run(
          c,
          async (g) => {
            await g.removeMember(
              c.var.actor.id,
              c.req.param("conversationId"),
              c.req.param("memberId"),
            );
            return c.body(null, 204);
          },
          () => notFound(c),
        ),
    )
    .get(
      "/conversations/:conversationId/messages",
      route("listConversationMessages", {
        querySchema: listMessagesQuery,
      }),
      (c) =>
        run(
          c,
          async (g) => {
            const data = await g.list(
              c.var.actor.id,
              c.req.param("conversationId"),
            );
            const messages = (data.messages ?? [])
              .map((msg) => {
                const { ownerUserId, agentId, personId, botId, role, ...rest } =
                  msg as Record<string, unknown>;
                const resolvedBotId =
                  botId !== undefined ? botId : (agentId ?? null);
                return {
                  ...rest,
                  personId:
                    personId !== undefined ? personId : (ownerUserId ?? null),
                  botId: resolvedBotId,
                  role: role ?? (resolvedBotId ? "bot" : "person"),
                };
              })
              .reverse();
            return c.json({ messages, nextCursor: null }, 200);
          },
          () => notFound(c),
        ),
    )
    .post(
      "/conversations/:conversationId/messages",
      route("sendConversationMessage", 202),
      (c) =>
        run(
          c,
          async (g) => {
            const body = await O.readJsonObject(c);
            if (!body)
              return O.problem(
                c,
                400,
                "Message payload must be a JSON object.",
              );
            const agentId =
              body.botId !== undefined ? body.botId : body.agentId;
            const sent = await g.send(
              c.var.actor.id,
              c.req.param("conversationId"),
              {
                id: body.id,
                ...(body.text !== undefined ? { text: body.text } : {}),
                ...(agentId !== undefined ? { agentId } : {}),
                ...(body.attachments !== undefined
                  ? { attachments: body.attachments }
                  : {}),
              },
            );
            return c.json(sent, 202);
          },
          () => unconfigured(c),
        ),
    );
}

export type GroupsTransportRoutes = ReturnType<
  typeof createGroupsTransportRoutes
>;
