import {
  type BotNotify,
  UPDATE_KINDS,
  UPDATE_TRANSPORTS,
  type UpdateKind,
  type UpdateTransport,
} from "../../agents/lifecycle";
import type { BotLifecycleServices } from "../../agents/lifecycle-routes";
import type { AgentProfileStore } from "../../agents/profile-store";
import { type AuditStore, recordAuditEvent } from "../../audit/sink";
import { registerPushDeviceOp } from "../../delivery/ops";
import * as O from "../org";
import { type DeliveryAuthDeps, mapDeliveryError } from "./deliveries.routes";

const r1 = O.tagOp("Devices");
const r2 = O.tagOp("Notification settings");
const P = "/people/:personId";
const D = `${P}/devices`;
const N = `${P}/notification-settings`;
const B = `${P}/bot-notification-settings/:botId`;
const NOTIFY_VALUES: readonly BotNotify[] = ["all", "needs_input", "none"];
type TransportId = "push" | "slack" | "teams" | "sms";
const TRANSPORT_TITLES: Record<TransportId, string> = {
  push: "Push notifications",
  slack: "Slack",
  teams: "Microsoft Teams",
  sms: "Text messages",
};

const toDevice = (row: {
  id: string;
  platform: string;
  createdAt?: string | Date | null;
}) => ({
  id: row.id,
  platform: row.platform,
  createdAt: O.toIsoString(row.createdAt) ?? O.EPOCH_ISO,
});

const toRouting = (
  raw?: Partial<Record<UpdateKind, "all" | UpdateTransport[]>>,
) =>
  Object.fromEntries(UPDATE_KINDS.map((k) => [k, raw?.[k] ?? "all"])) as Record<
    UpdateKind,
    "all" | UpdateTransport[]
  >;

export interface NotificationsRouteDeps {
  agentProfileStore?: Pick<AgentProfileStore, "get">;
  auditStore?: AuditStore;
  coworker?: {
    delivery?: { authenticated: DeliveryAuthDeps };
    lifecycle?: BotLifecycleServices;
  };
}

/** Org-scoped Push Devices & Notification Routing Settings routes (8 chained routes). */
export function createNotificationsRoutes(deps: NotificationsRouteDeps) {
  const delivery = deps.coworker?.delivery?.authenticated;
  const lifecycle = deps.coworker?.lifecycle;
  const { agentProfileStore: profiles, auditStore } = deps;
  const self = O.selfOnlyMw;
  const runDel = O.svcRunner(
    delivery,
    "Sending updates outside Supabots isn't set up on this deployment.",
    mapDeliveryError,
    "delivery_not_configured",
    503,
  );
  const noNotif = (c: O.OrgContext) =>
    O.unavail(
      c,
      "Notification settings aren't available on this deployment.",
      "notifications_not_configured",
    );
  const readRouting = async (userId: string) =>
    toRouting(
      lifecycle ? await lifecycle.lifecycle.routing(userId) : undefined,
    );

  return O.orgFactory
    .createApp()
    .get(D, r1("listDevices"), self, async (c) => {
      const devices = delivery
        ? (await delivery.store.devices(c.var.actor.id))
            .filter((r) => r.enabled !== false)
            .map(toDevice)
        : [];
      return c.json({ devices, nextCursor: null }, 200);
    })
    .put(`${D}/:deviceId`, r1("registerDevice"), self, (c) =>
      runDel(c, async (d) => {
        const id = c.req.param("deviceId");
        const b = (await O.readJsonObject(c)) ?? {};
        const { input } = await registerPushDeviceOp(d, c.var.actor.id, {
          id,
          token: b.token,
          projectId: b.projectId,
          platform: b.platform,
        });
        const stored = (await d.store.devices(c.var.actor.id)).find(
          (r) => r.id === id,
        );
        const device = stored
          ? toDevice(stored)
          : {
              id,
              platform: input.platform,
              createdAt: new Date().toISOString(),
            };
        return c.json({ device }, 200);
      }),
    )
    .delete(`${D}/:deviceId`, r1("deleteDevice", 204), self, (c) =>
      !delivery
        ? O.problem(c, 404, "Device not found.", "device_not_found")
        : runDel(c, async (d) => {
            await d.store.removeDevice(c.var.actor.id, c.req.param("deviceId"));
            return c.body(null, 204);
          }),
    )
    .get("/notification-transports", r2("listNotificationTransports"), (c) => {
      const avail: Record<TransportId, boolean> = delivery
        ? {
            push: Boolean(delivery.pushProjectId),
            slack: Boolean(delivery.slack),
            teams: Boolean(delivery.slack),
            sms: Boolean(delivery.twilio),
          }
        : { push: false, slack: false, teams: false, sms: false };
      const notificationTransports = (
        Object.keys(TRANSPORT_TITLES) as TransportId[]
      )
        .filter((id) => avail[id])
        .map((id) => ({ id, title: TRANSPORT_TITLES[id] }));
      return c.json({ notificationTransports, nextCursor: null }, 200);
    })
    .get(N, r2("getNotificationSettings"), self, async (c) =>
      c.json({ routing: await readRouting(c.var.actor.id) }, 200),
    )
    .patch(N, r2("updateNotificationSettings"), self, async (c) => {
      const routing = (await O.readJsonObject(c))?.routing ?? {};
      if (!routing || typeof routing !== "object" || Array.isArray(routing))
        return O.problem(
          c,
          400,
          "Supply routing as an object of update kinds.",
          "invalid_routing",
        );
      const entries = routing as Record<string, unknown>;
      for (const kind of UPDATE_KINDS) {
        if (entries[kind] === undefined) continue;
        if (!lifecycle) return noNotif(c);
        const t = entries[kind];
        const value =
          t === "all"
            ? ("all" as const)
            : Array.isArray(t) &&
                t.every(
                  (x) =>
                    typeof x === "string" &&
                    UPDATE_TRANSPORTS.includes(x as UpdateTransport),
                )
              ? (t as UpdateTransport[])
              : null;
        if (value === null)
          return O.problem(
            c,
            400,
            "Choose slack, sms and push, or all of them.",
          );
        await lifecycle.lifecycle.setRouting(c.var.actor.id, kind, value);
      }
      return c.json({ routing: await readRouting(c.var.actor.id) }, 200);
    })
    .get(B, r2("getBotNotificationSettings"), self, async (c) => {
      const botId = c.req.param("botId");
      if (!lifecycle) return c.json({ botId, notify: "all" }, 200);
      if (profiles && !(await profiles.get(c.var.actor, botId)))
        return O.problem(c, 404, "Couldn't find that Bot.");
      const lc = await lifecycle.lifecycle.get(c.var.actor.id, botId);
      return c.json({ botId, notify: lc.notify ?? "all" }, 200);
    })
    .patch(B, r2("updateBotNotificationSettings"), self, async (c) => {
      if (!lifecycle) return noNotif(c);
      const botId = c.req.param("botId");
      if (profiles && !(await profiles.get(c.var.actor, botId)))
        return O.problem(c, 404, "Couldn't find that Bot.");
      const notify = (await O.readJsonObject(c))?.notify;
      if (
        typeof notify !== "string" ||
        !NOTIFY_VALUES.includes(notify as BotNotify)
      )
        return O.problem(c, 400, "Choose all, needs_input or none.");
      await lifecycle.lifecycle.setNotify(
        c.var.actor.id,
        botId,
        notify as BotNotify,
      );
      if (auditStore)
        await recordAuditEvent(auditStore, {
          eventType: "bot.notifications_changed",
          targetType: "agent",
          targetId: botId,
          actorUserId: c.var.actor.id,
          payload: { bot: botId, actor: c.var.actor.email, notify },
        }).catch(() => {});
      const lc = await lifecycle.lifecycle.get(c.var.actor.id, botId);
      return c.json({ botId, notify: lc.notify ?? notify }, 200);
    });
}

export type NotificationsRoutes = ReturnType<typeof createNotificationsRoutes>;
