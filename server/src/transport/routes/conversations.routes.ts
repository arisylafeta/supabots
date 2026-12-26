import { z } from "zod";
import type { AgentProfileStore } from "../../agents/profile-store";
import type { AuditStore } from "../../audit/sink";
import { mapStoreError } from "../../channels/channel-input";
import type { ChannelStore } from "../../channels/channel-types";
import {
  type GroupConversations,
  GroupNotFoundError,
  GroupRefusedError,
} from "../../channels/group";
import {
  createChannelOp,
  deleteChannelOp,
  getChannelOp,
  listChannelsOp,
  patchChannelOp,
} from "../../channels/ops";
import type { PluginStore } from "../../plugins/store";
import type { IntentRouter } from "../../routing/classify";
import {
  createCoworkerRoutingService,
  MAX_ROUTING_TEXT_LENGTH,
} from "../../routing/service";
import type { UserPreferencesStore } from "../../user-preferences";
import * as O from "../org";

const route = O.tagOp("Conversations");

const listConversationsQuery = z.object({
  q: z.string().optional(),
  cursor: z.string().optional(),
  limit: z.string().optional(),
});
const deleteConversationQuery = z.object({
  discardFailedStart: z.string().optional(),
});

function mapConversation(raw: Record<string, unknown>) {
  const { agentIds, lastMessageAgentId, botIds, lastMessageBotId, ...rest } =
    raw;
  return {
    ...rest,
    botIds: (botIds ?? agentIds ?? []) as string[],
    ...(lastMessageBotId !== undefined || lastMessageAgentId !== undefined
      ? {
          lastMessageBotId: (lastMessageBotId ?? lastMessageAgentId ?? null) as
            | string
            | null,
        }
      : {}),
  };
}

export interface ConversationsRouteDeps {
  channelStore?: ChannelStore;
  agentProfileStore?: AgentProfileStore;
  intentRouter?: IntentRouter;
  pluginStore?: PluginStore;
  auditStore?: AuditStore;
  userPreferences?: UserPreferencesStore;
  coworker?: { groups?: GroupConversations };
}

/** Org-scoped Conversations CRUD & Routing routes (6 chained routes). */
export function createConversationsRoutes(deps: ConversationsRouteDeps) {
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
    fn: (s: ChannelStore) => Promise<R2>,
  ) {
    if (!chStore) return missing();
    try {
      return await fn(chStore);
    } catch (error) {
      return O.toProblemResponse(c, mapStoreError(c, error));
    }
  }
  const notFound = (c: O.OrgContext) =>
    O.problem(c, 404, "Couldn't find that conversation.");
  const unconfigured = (c: O.OrgContext) =>
    O.problem(c, 503, "Conversations are not configured.");

  return O.orgFactory
    .createApp()
    .get(
      "/conversations",
      route("listConversations", { querySchema: listConversationsQuery }),
      (c) =>
        withCh(
          c,
          () => c.json({ conversations: [], nextCursor: null }, 200),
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
              : O.problem(c, 400, res.error);
          },
        ),
    )
    .post("/conversations", route("createConversation", 201), async (c) => {
      const body = await O.readJsonObject(c);
      if (!body) return O.problem(c, 400, "Send a JSON object with botIds.");
      const agentIds = body.botIds ?? body.agentIds;
      const rawTitle = body.title !== undefined ? body.title : body.name;
      const input = {
        agentIds,
        ...(rawTitle !== undefined ? { title: rawTitle } : {}),
      };
      if (body.group === true) {
        const groups = deps.coworker?.groups;
        if (!groups)
          return O.problem(c, 503, "Group conversations are not configured.");
        try {
          const channel = await groups.create(c.var.actor.id, input);
          return c.json(
            {
              conversation: mapConversation(
                Object.fromEntries(Object.entries(channel)),
              ),
            },
            201,
          );
        } catch (error) {
          if (error instanceof GroupNotFoundError)
            return O.problem(c, 404, error.message);
          if (error instanceof GroupRefusedError || error instanceof z.ZodError)
            return O.problem(c, 400, error.message);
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
            : O.problem(c, 400, res.error);
        },
      );
    })
    .post(
      "/conversations/route",
      route("routeConversationMessage"),
      async (c) => {
        if (!routingService)
          return O.problem(c, 503, "Routing is not configured.");
        const body = await O.readJsonObject(c);
        const text = typeof body?.text === "string" ? body.text.trim() : "";
        if (!text) return O.problem(c, 400, "A message is required.");
        if (text.length > MAX_ROUTING_TEXT_LENGTH)
          return O.problem(
            c,
            400,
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
          return O.problem(c, 400, "Skills must be an array of commands.");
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
    .get("/conversations/:conversationId", route("getConversation"), (c) =>
      withCh(
        c,
        () => notFound(c),
        async (s) => {
          const ch = await getChannelOp(
            s,
            c.var.actor,
            c.req.param("conversationId"),
          );
          return ch
            ? c.json({ conversation: mapConversation(ch) }, 200)
            : notFound(c);
        },
      ),
    )
    .patch("/conversations/:conversationId", route("updateConversation"), (c) =>
      withCh(
        c,
        () => unconfigured(c),
        async (s) => {
          const res = await patchChannelOp(
            s,
            c.var.actor,
            c.req.param("conversationId"),
            await O.readJsonObject(c),
          );
          return res.ok ? c.json(res.data, 200) : O.problem(c, 400, res.error);
        },
      ),
    )
    .delete(
      "/conversations/:conversationId",
      route("deleteConversation", {
        querySchema: deleteConversationQuery,
        responseStatus: 204,
      }),
      (c) =>
        withCh(
          c,
          () => notFound(c),
          async (s) => {
            await deleteChannelOp(
              s,
              c.var.actor,
              c.req.param("conversationId"),
              c.req.query("discardFailedStart") === "true",
              auditStore,
            );
            return c.body(null, 204);
          },
        ),
    );
}

export type ConversationsRoutes = ReturnType<typeof createConversationsRoutes>;
