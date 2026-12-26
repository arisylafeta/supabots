import {
  mutationOptions,
  type QueryClient,
  queryOptions,
} from "@tanstack/react-query";
import {
  confirmPhoneDestination,
  deleteDestination,
  deleteDevice,
  linkChatDestination,
  listDeliveries,
  listDestinations,
  listDevices,
  listNotificationTransports,
  verifyPhoneDestination,
} from "@/lib/api/domains/deliveries";
import { allPages, invMut, once } from "@/lib/api/every-page";
import type { Delivery, Destination, Device } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import type { UpdateTransport } from "@/lib/bot-lifecycle/queries";
import { ClientError } from "@/lib/client";

/**
 * How a person's Bots reach them outside OpenBot, through the API: their phones for push
 * notifications, the Slack, Teams and phone destinations their conversations continue in, what was
 * sent to them, and which of those ways this deployment has. Each is the person's own (`me`).
 */

export type { Delivery, Destination, Device };

/** Whether each way of reaching a person is set up on this deployment. */
export type Transports = Record<UpdateTransport, boolean>;

export const deliveryKeys = {
  all: ["delivery"] as const,
  destinations: ["delivery", "destinations"] as const,
  devices: ["delivery", "devices"] as const,
  deliveries: ["delivery", "deliveries"] as const,
  transports: ["delivery", "transports"] as const,
};

const ME = "me";
const FALLBACK = "Could not load reachability";

/** Where the person's conversations continue now, the first connected first. */
export const destinationsQueryOptions = () =>
  queryOptions({
    queryKey: deliveryKeys.destinations,
    queryFn: ({ signal }): Promise<Destination[]> =>
      allPages("destinations", (p) =>
        listDestinations(organizationId(), ME, p, {
          signal,
          fallback: FALLBACK,
        }),
      ),
    // A Slack or Teams link is finished from the chat app, so the list is read again until it shows.
    refetchInterval: 10_000,
  });

/** The person's phones that get push notifications. */
export const devicesQueryOptions = () =>
  queryOptions({
    queryKey: deliveryKeys.devices,
    queryFn: ({ signal }): Promise<Device[]> =>
      allPages("devices", (p) =>
        listDevices(organizationId(), ME, p, { signal, fallback: FALLBACK }),
      ),
    refetchInterval: 10_000,
  });

/** The hundred newest things sent to the person outside OpenBot. */
export const deliveriesQueryOptions = () =>
  queryOptions({
    queryKey: deliveryKeys.deliveries,
    queryFn: async ({ signal }): Promise<Delivery[]> =>
      (
        await listDeliveries(
          organizationId(),
          ME,
          { limit: 100 },
          { signal, fallback: FALLBACK },
        )
      ).deliveries,
    refetchInterval: 10_000,
  });

/** Which of push, Slack, Teams and text messages this deployment has set up. */
export const transportsQueryOptions = () =>
  queryOptions({
    queryKey: deliveryKeys.transports,
    queryFn: async ({ signal }): Promise<Transports> => {
      const offered = await allPages("notificationTransports", (p) =>
        listNotificationTransports(organizationId(), p, {
          signal,
          fallback: FALLBACK,
        }),
      );
      const set = new Set(offered.map((t) => t.id));
      return {
        push: set.has("push"),
        slack: set.has("slack"),
        teams: set.has("teams"),
        sms: set.has("sms"),
      };
    },
    // Set where OpenBot runs and read at its start, so it doesn't change while a screen is open.
    staleTime: 60_000,
  });

/** A one-time `link <code>` message for the OpenBot app in Slack or Teams. */
export type ChatLink = {
  platform: "slack" | "teams";
  code: string;
  command: string;
  /** When the code stops working, in milliseconds since the epoch. */
  expiresAt: number;
};

export async function startChatLink(target: {
  channelId: string;
  agentId: string;
  platform: "slack" | "teams";
}): Promise<ChatLink> {
  const link = await linkChatDestination(
    organizationId(),
    ME,
    {
      platform: target.platform,
      conversationId: target.channelId,
      botId: target.agentId,
    },
    once(),
    {
      fallback: `Could not start linking ${target.platform === "teams" ? "Teams" : "Slack"}`,
    },
  );
  return { ...link, expiresAt: Date.parse(link.expiresAt) };
}

/** Text a verification code to a phone. The verification's id is what confirms it. */
export async function startSms(target: {
  channelId: string;
  agentId: string;
  phone: string;
}): Promise<string> {
  const verification = await verifyPhoneDestination(
    organizationId(),
    ME,
    {
      phone: target.phone,
      conversationId: target.channelId,
      botId: target.agentId,
    },
    once(),
    { fallback: "Could not verify this phone" },
  );
  return verification.verificationId;
}

export const confirmSms = (challengeId: string, code: string) =>
  confirmPhoneDestination(
    organizationId(),
    ME,
    { verificationId: challengeId, code },
    once(),
    { fallback: "Could not confirm this phone" },
  );

/** Something already gone is done: the API answers it as not found. */
async function gone(remove: () => Promise<unknown>) {
  try {
    await remove();
  } catch (error) {
    if (error instanceof ClientError && error.status === 404) return;
    throw error;
  }
}

export const removeDeliveryBinding = (id: string) =>
  gone(() =>
    deleteDestination(organizationId(), ME, id, once(), {
      fallback: "Could not disconnect",
    }),
  );

export const removePushDevice = (id: string) =>
  gone(() =>
    deleteDevice(organizationId(), ME, id, once(), {
      fallback: "Could not remove this device",
    }),
  );

export const removePushDeviceMutationOptions = (qc: QueryClient) =>
  invMut(qc, [deliveryKeys.devices], removePushDevice, "settled");

export const removeDeliveryBindingMutationOptions = (qc: QueryClient) =>
  invMut(qc, [deliveryKeys.destinations], removeDeliveryBinding);

/**
 * Ask for a one-time `link <code>` message. No `queryClient`: nothing is linked until the code is
 * sent from Slack or Teams, so nothing cached has changed yet and there is nothing to invalidate.
 */
export const startChatLinkMutationOptions = () =>
  mutationOptions({ mutationFn: startChatLink });

/**
 * Text a verification code to a phone. No `queryClient`, for the same reason as a link message: the
 * phone is not connected until the code comes back through `confirmSms`.
 */
export const startSmsMutationOptions = () =>
  mutationOptions({ mutationFn: startSms });

export const confirmSmsMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [deliveryKeys.destinations],
    ({ challengeId, code }: { challengeId: string; code: string }) =>
      confirmSms(challengeId, code),
  );
