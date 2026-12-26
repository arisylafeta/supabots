import { z } from "zod";
import {
  mapStoreError,
  parseActivityInput,
} from "../../channels/channel-input";
import type { ChannelStore } from "../../channels/channel-types";
import { GroupNotFoundError, GroupRefusedError } from "../../channels/group";
import {
  createChannelOp,
  deleteChannelOp,
  getChannelOp,
  listChannelsOp,
  patchChannelOp,
} from "../../channels/ops";
import {
  createCoworkerRoutingService,
  MAX_ROUTING_TEXT_LENGTH,
} from "../../routing/service";
import type { TransportDeps } from "../deps";
import * as O from "../org";
import * as S from "../schemas";

const route = O.tagOp("Conversations");
const rReact = O.tagOp("Reactions");
const listConversationsQuery = z.object({ q: S.so, cursor: S.so, limit: S.so });
const deleteConversationQuery = z.object({ discardFailedStart: S.so });
const reactionsQuery = z.object({ threadId: S.s });

function mapConversation(raw: Record<string, unknown>) {
  const { agentIds, lastMessageAgentId, botIds, lastMessageBotId, ...rest } =
    raw;
  return {
    ...rest,
    id: String(raw.id ?? ""),
    name: String(raw.name ?? raw.title ?? ""),
    botIds: (botIds ?? agentIds ?? []) as string[],
    threadId: String(raw.threadId ?? raw.id ?? ""),
    active: Boolean(raw.active ?? true),
    lastMessageAt: (raw.lastMessageAt as string | null | undefined) ?? null,
    ...(lastMessageBotId !== undefined || lastMessageAgentId !== undefined
      ? {
          lastMessageBotId: (lastMessageBotId ?? lastMessageAgentId ?? null) as
            | string
            | null,
        }
      : {}),
  };
}

/** Org-scoped Conversations CRUD, Routing, State Actions & Reactions routes (11 chained routes). */
export function createConversationsRoutes(deps: TransportDeps) {
  const { channelStore: chStore, pluginStore: ps, auditStore } = deps;
  const routingService =
    deps.agentProfileStore && deps.intentRouter
      ? createCoworkerRoutingService({
          store: deps.agentProfileStore,
          router: deps.intentRouter,
          auditStore,
          skillsFor: ps
            ? async (id) =>
                (await ps.listForAgent(id)).skills.map((s) => s.slug)
            : undefined,
          reachableSystems: ps
            ? async (id) => [
                ...new Set(
                  (await ps.listForAgent(id)).tools.map(
                    (t) =>
                      t.toolName.replace(/^mcp__/, "").split("__")[0] ??
                      t.toolName,
                  ),
                ),
              ]
            : undefined,
        })
      : undefined;

  async function withCh<R1, R2>(
    c: O.OrgContext,
    missing: () => R1,
    fn: (s: ChannelStore, id: string) => Promise<R2>,
  ) {
    if (!chStore) return missing();
    try {
      return await fn(chStore, c.req.param("conversationId") ?? "");
    } catch (error) {
      return O.toProblemResponse(c, mapStoreError(c, error));
    }
  }
  const notFound = (c: O.OrgContext) =>
    O.notFound(c, "Couldn't find that conversation.");
  const unconfigured = (c: O.OrgContext) =>
    O.problem(c, 503, "Conversations are not configured.");
  const C = "/conversations/:conversationId";

  return O.orgFactory
    .createApp()
    .get(
      "/conversations",
      route.list(
        "listConversations",
        "conversations",
        S.conversationSchema,
        listConversationsQuery,
      ),
      (c) =>
        withCh(
          c,
          () =>
            O.page(
              c,
              "conversations",
              [] as ReturnType<typeof mapConversation>[],
            ),
          async (s) => {
            const sp = new URL(c.req.url).searchParams;
            const res = await listChannelsOp(
              s,
              c.var.actor,
              sp,
              Boolean(sp.get("q")?.trim()),
            );
            return res.ok
              ? c.json(
                  {
                    conversations: res.data.channels.map(mapConversation),
                    nextCursor: res.data.nextCursor,
                  },
                  200,
                )
              : O.badRequest(c, res.error);
          },
        ),
    )
    .post(
      "/conversations",
      route(
        "createConversation",
        201,
        S.createConversationInputSchema,
        S.conversationWrapSchema,
      ),
      async (c) => {
        const body = await O.readJsonObject(c);
        if (!body) return O.badRequest(c, "Send a JSON object with botIds.");
        const input = {
          agentIds: body.botIds ?? body.agentIds,
          ...(body.title !== undefined || body.name !== undefined
            ? { title: body.title !== undefined ? body.title : body.name }
            : {}),
        };
        if (body.group === true) {
          const groups = deps.coworker?.groups;
          if (!groups)
            return O.problem(c, 503, "Group conversations are not configured.");
          try {
            const ch = await groups.create(c.var.actor.id, input);
            return c.json(
              {
                conversation: mapConversation(
                  Object.fromEntries(Object.entries(ch)),
                ),
              },
              201,
            );
          } catch (error) {
            if (error instanceof GroupNotFoundError)
              return O.notFound(c, error.message);
            if (
              error instanceof GroupRefusedError ||
              error instanceof z.ZodError
            )
              return O.badRequest(c, error.message);
            throw error;
          }
        }
        return withCh(
          c,
          () => unconfigured(c),
          async (s) => {
            const res = await createChannelOp(
              s,
              c.var.actor,
              input,
              deps.userPreferences,
            );
            return res.ok
              ? c.json({ conversation: mapConversation(res.data) }, 201)
              : O.badRequest(c, res.error);
          },
        );
      },
    )
    .post(
      "/conversations/route",
      route(
        "routeConversationMessage",
        S.routeConversationInputSchema,
        S.routeConversationResSchema,
      ),
      async (c) => {
        if (!routingService)
          return O.problem(c, 503, "Routing is not configured.");
        const body = await O.readJsonObject(c);
        const text = typeof body?.text === "string" ? body.text.trim() : "";
        if (!text) return O.badRequest(c, "A message is required.");
        if (text.length > MAX_ROUTING_TEXT_LENGTH)
          return O.badRequest(
            c,
            `A message of at most ${MAX_ROUTING_TEXT_LENGTH} characters is required.`,
          );
        const rawAgent = body?.botId !== undefined ? body.botId : body?.agentId;
        const agentId =
          typeof rawAgent === "string" && rawAgent.trim()
            ? rawAgent.trim()
            : null;
        if (
          body?.skillSlugs !== undefined &&
          (!Array.isArray(body.skillSlugs) ||
            !body.skillSlugs.every(
              (s) => typeof s === "string" && /^[a-z0-9][a-z0-9-]*$/.test(s),
            ))
        )
          return O.badRequest(c, "Skills must be an array of commands.");
        const skillSlugs = body?.skillSlugs as string[] | undefined;
        const detail = await routingService.routeDetailed({
          actor: c.var.actor,
          text,
          agentId,
          skillSlugs,
        });
        const { result } = detail;
        if (result.kind === "none")
          return O.problem(
            c,
            agentId ? 404 : 409,
            agentId
              ? "That Bot isn't one you can use."
              : skillSlugs?.length
                ? "No Bot offers all the selected skills. Choose different skills or a Bot with @."
                : "No Bot is available.",
          );
        if (result.kind === "ambiguous")
          return O.problem(c, 409, "More than one Bot has that name.", {
            extra: { names: result.names },
          });
        const base = {
          botId: result.agentId,
          name: result.name,
          reason: result.reason,
          fallback: result.fallback,
          viaMention: result.viaMention,
        };
        return c.json(
          agentId ? base : { ...base, undecided: detail.undecided },
          200,
        );
      },
    )
    .get(C, route("getConversation", S.conversationWrapSchema), (c) =>
      withCh(
        c,
        () => notFound(c),
        async (s, id) => {
          const ch = await getChannelOp(s, c.var.actor, id);
          return ch
            ? c.json({ conversation: mapConversation(ch) }, 200)
            : notFound(c);
        },
      ),
    )
    .patch(
      C,
      route(
        "updateConversation",
        S.updateConversationInputSchema,
        S.conversationWrapSchema,
      ),
      (c) =>
        withCh(
          c,
          () => unconfigured(c),
          async (s, id) => {
            const res = await patchChannelOp(
              s,
              c.var.actor,
              id,
              await O.readJsonObject(c),
            );
            return res.ok ? c.json(res.data, 200) : O.badRequest(c, res.error);
          },
        ),
    )
    .delete(
      C,
      route("deleteConversation", {
        querySchema: deleteConversationQuery,
        responseStatus: 204,
      }),
      (c) =>
        withCh(
          c,
          () => notFound(c),
          async (s, id) => {
            await deleteChannelOp(
              s,
              c.var.actor,
              id,
              c.req.query("discardFailedStart") === "true",
              auditStore,
            );
            return c.body(null, 204);
          },
        ),
    )
    .post(`${C}/mark-read`, route("markConversationRead", 204), (c) =>
      withCh(
        c,
        () => notFound(c),
        async (s, id) => {
          await s.markRead(c.var.actor, id);
          return c.body(null, 204);
        },
      ),
    )
    .post(`${C}/activity`, route("recordConversationActivity", 204), (c) =>
      withCh(
        c,
        () => notFound(c),
        async (s, id) => {
          const body = await O.readJsonObject(c);
          if (!body)
            return O.badRequest(c, "Activity payload must be a JSON object.");
          const parsed = parseActivityInput({
            text: body.text,
            agentId: body.botId !== undefined ? body.botId : body.agentId,
            at: body.at,
          });
          if (!parsed.ok) return O.badRequest(c, parsed.error);
          if (!id.trim()) return O.badRequest(c, "A channel id is required.");
          await s.recordActivity(c.var.actor, id, parsed.value);
          return c.body(null, 204);
        },
      ),
    )
    .post(`${C}/signal-busy`, route("signalConversationBusy", 204), (c) =>
      withCh(
        c,
        () => notFound(c),
        async (s, id) => {
          const body = await O.readJsonObject(c);
          if (typeof body?.busy !== "boolean")
            return O.badRequest(c, "busy must be true or false");
          if (!id.trim()) return O.badRequest(c, "A channel id is required.");
          await s.signalChannelBusy(c.var.actor, id, body.busy);
          return c.body(null, 204);
        },
      ),
    )
    .post(`${C}/join-tokens`, route("createConversationJoinToken"), (c) =>
      O.problem(
        c,
        501,
        "Conversation join tokens are not used in embedded-threads mode.",
        "join_tokens_unavailable",
      ),
    )
    .get(
      "/reactions",
      rReact("listReactions", { querySchema: reactionsQuery }),
      (c) => O.page(c, "reactions", []),
    );
}

export type ConversationsRoutes = ReturnType<typeof createConversationsRoutes>;
