import type { OpenTagTransport } from "../../delivery/opentag";
import {
  classifyDeliveryError,
  confirmSmsOp,
  type DeliveryScopeResolver,
  startChatLinkOp,
  startSmsVerifyOp,
} from "../../delivery/ops";
import type { DeliveryStore } from "../../delivery/store";
import type { TwilioTransport } from "../../delivery/twilio";
import * as O from "../org";

const r1 = O.tagOp("Deliveries");
const r2 = O.tagOp("Destinations");
const expires10m = () => new Date(Date.now() + 10 * 60_000).toISOString();

const toDestination = (row: {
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

const toDelivery = (row: {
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

export function mapDeliveryError(c: O.OrgContext, error: unknown) {
  const m = classifyDeliveryError(error);
  return O.problem(c, m.status, m.message);
}

const NO_DELIVERY =
  "Sending updates outside Supabots isn't set up on this deployment.";
export const deliveryNotConfigured = (c: O.OrgContext) =>
  O.unavail(c, NO_DELIVERY, "delivery_not_configured");

export interface DeliveryAuthDeps {
  store: DeliveryStore;
  scopeFor: DeliveryScopeResolver;
  slack?: OpenTagTransport;
  twilio?: TwilioTransport;
  pushProjectId?: string;
}

export interface DeliveriesRouteDeps {
  coworker?: { delivery?: { authenticated: DeliveryAuthDeps } };
}

/** Org-scoped Outbound Deliveries & Chat/SMS Destinations routes (6 chained routes). */
export function createDeliveriesRoutes(deps: DeliveriesRouteDeps) {
  const delivery = deps.coworker?.delivery?.authenticated;
  const run = O.svcRunner(
    delivery,
    NO_DELIVERY,
    mapDeliveryError,
    "delivery_not_configured",
    503,
  );

  return O.orgFactory
    .createApp()
    .get(
      "/people/:personId/deliveries",
      r1("listDeliveries"),
      O.selfOnlyMw,
      async (c) =>
        c.json(
          {
            deliveries: delivery
              ? (await delivery.store.history(c.var.actor.id)).map(toDelivery)
              : [],
            nextCursor: null,
          },
          200,
        ),
    )
    .get(
      "/people/:personId/destinations",
      r2("listDestinations"),
      O.selfOnlyMw,
      async (c) =>
        c.json(
          {
            destinations: delivery
              ? (await delivery.store.listBindings(c.var.actor.id))
                  .filter((r) => r.enabled !== false)
                  .map(toDestination)
              : [],
            nextCursor: null,
          },
          200,
        ),
    )
    .post(
      "/people/:personId/destinations/link-chat",
      r2("linkChatDestination"),
      O.selfOnlyMw,
      (c) =>
        run(c, async (d) => {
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
      "/people/:personId/destinations/verify-phone",
      r2("verifyPhoneDestination"),
      O.selfOnlyMw,
      (c) =>
        run(c, async (d) => {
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
      "/people/:personId/destinations/confirm-phone",
      r2("confirmPhoneDestination", 201),
      O.selfOnlyMw,
      (c) =>
        run(c, async (d) => {
          const b = (await O.readJsonObject(c)) ?? {};
          const binding = await confirmSmsOp(d, c.var.actor.id, {
            challengeId: b.verificationId,
            code: b.code,
          });
          return c.json({ destination: toDestination(binding) }, 201);
        }),
    )
    .delete(
      "/people/:personId/destinations/:destinationId",
      r2("deleteDestination", 204),
      O.selfOnlyMw,
      (c) =>
        !delivery
          ? O.problem(c, 404, "Destination not found.", {
              code: "destination_not_found",
            })
          : run(c, async (d) => {
              await d.store.removeBinding(
                c.var.actor.id,
                c.req.param("destinationId"),
              );
              return c.body(null, 204);
            }),
    );
}

export type DeliveriesRoutes = ReturnType<typeof createDeliveriesRoutes>;
