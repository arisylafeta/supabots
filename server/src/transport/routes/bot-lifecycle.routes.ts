import {
  classifyAgentStoreError,
  recordBotAudit,
} from "../../agents/direct-helpers";
import {
  type BotLifecycleServices,
  buildBotAttention,
} from "../../agents/lifecycle-routes";
import type { AgentProfileStore } from "../../agents/profile-store";
import type { AuditStore } from "../../audit/sink";
import type { PluginStore } from "../../plugins/store";
import * as O from "../org";

const r1 = O.tagOp("Bots");
const r2 = O.tagOp("Follow-ups");

const mapLifecycle = (
  botId: string,
  raw: { paused: boolean; pausedAt: Date | string | null; notify: string },
) => ({
  botId,
  paused: raw.paused,
  pausedAt: O.toIsoString(raw.pausedAt),
  notify: raw.notify,
});

export interface BotLifecycleRouteDeps {
  coworker?: { lifecycle?: BotLifecycleServices };
  auditStore?: AuditStore;
  agentProfileStore?: AgentProfileStore;
  pluginStore?: PluginStore;
}

/** Org-scoped Bot Lifecycle, Activity, Attention & Follow-ups routes (9 chained routes). */
export function createBotLifecycleTransportRoutes(deps: BotLifecycleRouteDeps) {
  const svc = deps.coworker?.lifecycle;
  const auditStore = svc?.auditStore ?? deps.auditStore;
  const { agentProfileStore, pluginStore } = deps;

  async function withBot<R>(
    c: O.OrgContext,
    fn: (s: NonNullable<typeof svc>, botId: string) => Promise<R>,
  ) {
    if (!svc) return O.problem(c, 503, "Bot lifecycle is not available.");
    const botId = c.req.param("botId") ?? "";
    if (!botId.trim()) return O.problem(c, 400, "A Bot id is required.");
    const agent = await svc.profiles.get(c.var.actor, botId);
    if (!agent) return O.problem(c, 404, "Couldn't find that Bot.");
    return fn(svc, agent.id);
  }

  return O.orgFactory
    .createApp()
    .get("/bots/:botId/lifecycle", r1("getBotLifecycle"), (c) =>
      withBot(c, async (s, id) =>
        c.json(
          mapLifecycle(id, await s.lifecycle.get(c.var.actor.id, id)),
          200,
        ),
      ),
    )
    .post("/bots/:botId/pause", r1("pauseBot"), (c) =>
      withBot(c, async (s, id) => {
        const stoppedTurns = await s.lifecycle.pause(c.var.actor.id, id);
        await recordBotAudit(auditStore, c.var.actor, "bot.paused", id, {
          stoppedTurns,
        });
        return c.json(
          {
            lifecycle: mapLifecycle(
              id,
              await s.lifecycle.get(c.var.actor.id, id),
            ),
            stoppedTurns,
          },
          200,
        );
      }),
    )
    .post("/bots/:botId/resume", r1("resumeBot"), (c) =>
      withBot(c, async (s, id) => {
        await s.lifecycle.resume(c.var.actor.id, id);
        await recordBotAudit(auditStore, c.var.actor, "bot.resumed", id);
        return c.json(
          mapLifecycle(id, await s.lifecycle.get(c.var.actor.id, id)),
          200,
        );
      }),
    )
    .post("/bots/:botId/reset", r1("resetBot"), async (c) => {
      const body = await O.readJsonObject(c);
      if (typeof body?.validateOnly !== "boolean") {
        return O.problem(c, 400, "Send validateOnly: true or false.");
      }
      const validateOnly = body.validateOnly;
      return withBot(c, async (s, id) => {
        if (validateOnly) {
          return c.json(
            {
              validateOnly: true as const,
              deleted: await s.reset.plan(c.var.actor.id, id),
            },
            200,
          );
        }
        const deleted = await s.reset.execute(c.var.actor, id);
        await recordBotAudit(auditStore, c.var.actor, "bot.reset", id, {
          deleted,
        });
        return c.json({ validateOnly: false as const, deleted }, 200);
      });
    })
    .get("/bots/:botId/activity", r1("getBotActivity"), (c) =>
      withBot(c, async (s, id) =>
        c.json(await s.activity.forBot(c.var.actor.id, id), 200),
      ),
    )
    .post("/bots/:botId/stop-handoff", r1("stopBotHandoff", 204), async (c) => {
      const body = await O.readJsonObject(c);
      if (typeof body?.handoffId !== "string" || !body.handoffId.trim()) {
        return O.problem(c, 400, "handoffId is required.");
      }
      const handoffId = body.handoffId;
      return withBot(c, async (s, id) => {
        const stopped = await s.activity.stopHandoff(
          c.var.actor.id,
          id,
          handoffId,
        );
        if (!stopped)
          return O.problem(
            c,
            404,
            "That delegated task is not running or queued.",
          );
        await recordBotAudit(
          auditStore,
          c.var.actor,
          "bot.handoff_stopped",
          id,
          {
            hop: stopped.key,
            to: stopped.toBotId,
          },
        );
        return c.body(null, 204);
      });
    })
    .get(
      "/people/:personId/bot-attention",
      r1("listBotAttention"),
      async (c) => {
        const refused = O.selfOnly(c);
        if (refused) return refused;
        const res = svc ? await buildBotAttention(svc, c.var.actor) : null;
        return c.json(
          {
            attention:
              res?.bots.map(({ agentId, ...rest }) => ({
                botId: agentId,
                ...rest,
              })) ?? [],
            lastPingId: res?.lastPingId ?? null,
            nextCursor: null,
          },
          200,
        );
      },
    )
    .post(
      "/bots/:botId/follow-ups/:followUpId/cancel",
      r2("cancelFollowUp"),
      (c) =>
        !svc
          ? O.notAvailable(c, "Follow-ups aren't available on this deployment.")
          : withBot(c, async (s, id) => {
              const ok = await s.wakeUps.cancel(
                c.var.actor.id,
                id,
                c.req.param("followUpId"),
              );
              if (!ok)
                return O.problem(
                  c,
                  404,
                  "That follow-up has already run or was cancelled.",
                );
              return c.json({ cancelled: true }, 200);
            }),
    )
    .post(
      "/bots/:botId/report-decline",
      r1("reportBotDecline", 204),
      async (c) => {
        if (!agentProfileStore)
          return O.problem(
            c,
            503,
            "Bots are not available on this deployment.",
          );
        const botId = c.req.param("botId");
        const body = await O.readJsonObject(c);
        const reason =
          typeof body?.reason === "string" ? body.reason.trim() : "";
        if (!reason) return O.problem(c, 400, "A reason is required.");
        if (!(await agentProfileStore.get(c.var.actor, botId))) {
          return O.problem(c, 404, "Couldn't find that Bot.");
        }
        await recordBotAudit(auditStore, c.var.actor, "bot.declined", botId, {
          reason: reason.slice(0, 500),
          ...(typeof body?.request === "string" && body.request.trim()
            ? { request: body.request.trim().slice(0, 500) }
            : {}),
          reportedBy: "the Bot itself",
        });
        return c.body(null, 204);
      },
    )
    .get("/bots/:botId/handoff", r1("getBotHandoff"), async (c) => {
      if (!agentProfileStore)
        return O.problem(c, 503, "Bots are not available on this deployment.");
      const botId = c.req.param("botId");
      if (!botId.trim()) return O.problem(c, 400, "A Bot id is required.");
      try {
        if (!(await agentProfileStore.get(c.var.actor, botId))) {
          return O.problem(c, 404, "Couldn't find that Bot.");
        }
        return c.json(
          {
            handoff: {
              enabled: Boolean(pluginStore),
              canGrant: c.var.actor.role === "admin",
              reachable: pluginStore
                ? await pluginStore.botsReachableFrom(botId)
                : [],
              grantable: pluginStore
                ? ((await pluginStore.agentCanHandOn(botId)) ?? false)
                : false,
            },
          },
          200,
        );
      } catch (error) {
        const classified = classifyAgentStoreError(error);
        if (classified)
          return O.problem(c, classified.status, classified.detail);
        throw error;
      }
    });
}

export type BotLifecycleTransportRoutes = ReturnType<
  typeof createBotLifecycleTransportRoutes
>;
