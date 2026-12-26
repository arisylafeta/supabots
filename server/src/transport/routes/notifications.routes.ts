import {
  type BotNotify,
  UPDATE_KINDS,
  UPDATE_TRANSPORTS,
  type UpdateKind,
  type UpdateTransport,
} from "../../agents/lifecycle";
import { recordAuditEvent } from "../../audit/sink";
import {
  classifyDeliveryError,
  confirmSmsOp,
  registerPushDeviceOp,
  startChatLinkOp,
  startSmsVerifyOp,
} from "../../delivery/ops";
import type { TransportDeps } from "../deps";
import * as O from "../org";
import * as S from "../schemas";

const rDel = O.tagOp("Deliveries");
const rDst = O.tagOp("Destinations");
const rDev = O.tagOp("Devices");
const rNtf = O.tagOp("Notification settings");
const P = "/people/:personId";
const D = `${P}/devices`;
const N = `${P}/notification-settings`;
const B = `${P}/bot-notification-settings/:botId`;
const NOTIFY_VALUES: readonly BotNotify[] = ["all", "needs_input", "none"];
const NO_DELIVERY =
  "Sending updates outside Supabots isn't set up on this deployment.";
type TransportId = "push" | "slack" | "teams" | "sms";
const TRANSPORT_TITLES: Record<TransportId, string> = {
  push: "Push notifications",
  slack: "Slack",
  teams: "Microsoft Teams",
  sms: "Text messages",
};
const expires10m = () => new Date(Date.now() + 10 * 60_000).toISOString();

const toDest = (row: {
  id: string;
  transport: string;
  channelId: string;
  agentId: string;
  address: string;
  optedOutAt?: string | Date | null;
  createdAt?: string | Date | null;
}) => ({
  id: row.id,
  transport: row.transport,
  conversationId: row.channelId,
  botId: row.agentId,
  address: row.address,
  optedOutAt: O.toIsoString(row.optedOutAt),
  createdAt: O.toIsoString(row.createdAt) ?? O.EPOCH_ISO,
});

const toDeliv = (row: {
  id: string;
  transport: string;
  kind: string;
  state: string;
  error?: string | null;
  channelId: string;
  agentId: string;
  createdAt?: string | Date | null;
}) => ({
  id: row.id,
  transport: row.transport,
  kind: row.kind,
  state: row.state,
  error: row.error ?? null,
  conversationId: row.channelId,
  botId: row.agentId,
  createdAt: O.toIsoString(row.createdAt) ?? O.EPOCH_ISO,
});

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

const mapDeliveryError = (c: O.OrgContext, error: unknown) => {
  const m = classifyDeliveryError(error);
  return O.problem(c, m.status, m.message);
};

/** Org-scoped Deliveries, Destinations, Push Devices & Notification Settings (14 chained routes). */
export function createNotificationsRoutes(deps: TransportDeps) {
  const delivery = deps.coworker?.delivery?.authenticated;
  const lifecycle = deps.coworker?.lifecycle;
  const { agentProfileStore: profiles, auditStore } = deps;
  const self = O.selfOnlyMw;
  const runDel = O.svcRunner(
    delivery,
    NO_DELIVERY,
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
    .get(
      `${P}/deliveries`,
      rDel.list("listDeliveries", "deliveries", S.deliverySchema),
      self,
      async (c) =>
        O.page(
          c,
          "deliveries",
          delivery
            ? (await delivery.store.history(c.var.actor.id)).map(toDeliv)
            : ([] as ReturnType<typeof toDeliv>[]),
        ),
    )
    .get(
      `${P}/destinations`,
      rDst.list("listDestinations", "destinations", S.destinationSchema),
      self,
      async (c) =>
        O.page(
          c,
          "destinations",
          delivery
            ? (await delivery.store.listBindings(c.var.actor.id))
                .filter((r) => r.enabled !== false)
                .map(toDest)
            : ([] as ReturnType<typeof toDest>[]),
        ),
    )
    .post(
      `${P}/destinations/link-chat`,
      rDst(
        "linkChatDestination",
        S.startChatLinkInputSchema,
        S.linkChatResSchema,
      ),
      self,
      (c) =>
        runDel(c, async (d) => {
          const b = (await O.readJsonObject(c)) ?? {};
          const res = await startChatLinkOp(d, c.var.actor.id, {
            channelId: b.conversationId,
            agentId: b.botId,
            ...(b.platform !== undefined ? { platform: b.platform } : {}),
          });
          return c.json({ ...res, expiresAt: expires10m() }, 200);
        }),
    )
    .post(
      `${P}/destinations/verify-phone`,
      rDst(
        "verifyPhoneDestination",
        S.startSmsInputSchema,
        S.verifyPhoneResSchema,
      ),
      self,
      (c) =>
        runDel(c, async (d) => {
          const b = (await O.readJsonObject(c)) ?? {};
          const verificationId = await startSmsVerifyOp(d, c.var.actor.id, {
            channelId: b.conversationId,
            agentId: b.botId,
            phone: b.phone,
          });
          return c.json({ verificationId, expiresAt: expires10m() }, 200);
        }),
    )
    .post(
      `${P}/destinations/confirm-phone`,
      rDst(
        "confirmPhoneDestination",
        201,
        S.confirmSmsInputSchema,
        S.wrapSchema("destination", S.destinationSchema),
      ),
      self,
      (c) =>
        runDel(c, async (d) => {
          const b = (await O.readJsonObject(c)) ?? {};
          const binding = await confirmSmsOp(d, c.var.actor.id, {
            challengeId: b.verificationId,
            code: b.code,
          });
          return c.json({ destination: toDest(binding) }, 201);
        }),
    )
    .delete(
      `${P}/destinations/:destinationId`,
      rDst("deleteDestination", 204),
      self,
      (c) =>
        !delivery
          ? O.notFound(c, "Destination not found.", "destination_not_found")
          : runDel(c, async (d) => {
              await d.store.removeBinding(
                c.var.actor.id,
                c.req.param("destinationId"),
              );
              return c.body(null, 204);
            }),
    )
    .get(
      D,
      rDev.list("listDevices", "devices", S.deviceSchema),
      self,
      async (c) =>
        O.page(
          c,
          "devices",
          delivery
            ? (await delivery.store.devices(c.var.actor.id))
                .filter((r) => r.enabled !== false)
                .map(toDevice)
            : [],
        ),
    )
    .put(
      `${D}/:deviceId`,
      rDev(
        "registerDevice",
        S.registerDeviceInputSchema,
        S.wrapSchema("device", S.deviceSchema),
      ),
      self,
      (c) =>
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
          return c.json(
            {
              device: stored
                ? toDevice(stored)
                : {
                    id,
                    platform: input.platform,
                    createdAt: new Date().toISOString(),
                  },
            },
            200,
          );
        }),
    )
    .delete(`${D}/:deviceId`, rDev("deleteDevice", 204), self, (c) =>
      !delivery
        ? O.notFound(c, "Device not found.", "device_not_found")
        : runDel(c, async (d) => {
            await d.store.removeDevice(c.var.actor.id, c.req.param("deviceId"));
            return c.body(null, 204);
          }),
    )
    .get(
      "/notification-transports",
      rNtf.list(
        "listNotificationTransports",
        "notificationTransports",
        S.transportOptionSchema,
      ),
      (c) => {
        const avail: Record<TransportId, boolean> = delivery
          ? {
              push: Boolean(delivery.pushProjectId),
              slack: Boolean(delivery.slack),
              teams: Boolean(delivery.slack),
              sms: Boolean(delivery.twilio),
            }
          : { push: false, slack: false, teams: false, sms: false };
        return O.page(
          c,
          "notificationTransports",
          (Object.keys(TRANSPORT_TITLES) as TransportId[])
            .filter((id) => avail[id])
            .map((id) => ({ id, title: TRANSPORT_TITLES[id] })),
        );
      },
    )
    .get(
      N,
      rNtf("getNotificationSettings", S.notificationSettingsSchema),
      self,
      async (c) => c.json({ routing: await readRouting(c.var.actor.id) }, 200),
    )
    .patch(
      N,
      rNtf(
        "updateNotificationSettings",
        S.notificationSettingsSchema,
        S.notificationSettingsSchema,
      ),
      self,
      async (c) => {
        const routing = (await O.readJsonObject(c))?.routing ?? {};
        if (!routing || typeof routing !== "object" || Array.isArray(routing))
          return O.badRequest(
            c,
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
            return O.badRequest(
              c,
              "Choose slack, sms and push, or all of them.",
            );
          await lifecycle.lifecycle.setRouting(c.var.actor.id, kind, value);
        }
        return c.json({ routing: await readRouting(c.var.actor.id) }, 200);
      },
    )
    .get(
      B,
      rNtf("getBotNotificationSettings", S.botNotificationSettingsSchema),
      self,
      async (c) => {
        const botId = c.req.param("botId");
        if (!lifecycle) return c.json({ botId, notify: "all" as const }, 200);
        if (profiles && !(await profiles.get(c.var.actor, botId)))
          return O.notFound(c, "Couldn't find that Bot.");
        const lc = await lifecycle.lifecycle.get(c.var.actor.id, botId);
        return c.json({ botId, notify: lc.notify ?? "all" }, 200);
      },
    )
    .patch(
      B,
      rNtf(
        "updateBotNotificationSettings",
        S.updateBotNotificationInputSchema,
        S.botNotificationSettingsSchema,
      ),
      self,
      async (c) => {
        if (!lifecycle) return noNotif(c);
        const botId = c.req.param("botId");
        if (profiles && !(await profiles.get(c.var.actor, botId)))
          return O.notFound(c, "Couldn't find that Bot.");
        const notify = (await O.readJsonObject(c))?.notify;
        if (
          typeof notify !== "string" ||
          !NOTIFY_VALUES.includes(notify as BotNotify)
        )
          return O.badRequest(c, "Choose all, needs_input or none.");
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
      },
    );
}

export type NotificationsRoutes = ReturnType<typeof createNotificationsRoutes>;
