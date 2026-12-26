import { z } from "zod";

/** Canonical Zod 4 wire schemas for Deliveries, Destinations, Devices, Notifications & Voice. */

export const deliverySchema = z.object({
  id: z.string(),
  transport: z.enum(["push", "slack", "teams", "sms"]),
  kind: z.enum(["reply", "question", "approval", "attention"]),
  state: z.string(),
  error: z.string().nullable(),
  conversationId: z.string(),
  botId: z.string(),
  createdAt: z.string(),
});

export const ListDeliveriesResponse = z.object({
  deliveries: z.array(deliverySchema),
  nextCursor: z.string().nullable(),
});

export const destinationSchema = z.object({
  id: z.string(),
  transport: z.enum(["slack", "teams", "sms"]),
  conversationId: z.string(),
  botId: z.string(),
  address: z.string(),
  optedOutAt: z.string().nullable(),
  createdAt: z.string(),
});

export const ListDestinationsResponse = z.object({
  destinations: z.array(destinationSchema),
  nextCursor: z.string().nullable(),
});

export const LinkChatDestinationResponse = z.object({
  platform: z.string(),
  code: z.string(),
  command: z.string(),
  expiresAt: z.string(),
});

export const VerifyPhoneDestinationResponse = z.object({
  verificationId: z.string(),
  expiresAt: z.string(),
});

export const deviceSchema = z.object({
  id: z.string(),
  platform: z.enum(["ios", "android"]),
  createdAt: z.string(),
});

export const ListDevicesResponse = z.object({
  devices: z.array(deviceSchema),
  nextCursor: z.string().nullable(),
});

export const RegisterDeviceResponse = z.object({
  device: deviceSchema,
});

export const ListNotificationTransportsResponse = z.object({
  notificationTransports: z.array(
    z.object({
      id: z.enum(["push", "slack", "teams", "sms"]),
      title: z.string(),
    }),
  ),
  nextCursor: z.string().nullable(),
});

const routingValueSchema = z.union([
  z.literal("all"),
  z.array(z.enum(["push", "slack", "teams", "sms"])),
]);

export const notificationSettingsSchema = z.object({
  routing: z.object({
    progress: routingValueSchema,
    decision: routingValueSchema,
    question: routingValueSchema,
    attention: routingValueSchema,
  }),
});

export const GetNotificationSettingsResponse = notificationSettingsSchema;
export const UpdateNotificationSettingsResponse = notificationSettingsSchema;

export const botNotificationSettingsSchema = z.object({
  botId: z.string(),
  notify: z.string(),
});

export const GetBotNotificationSettingsResponse = botNotificationSettingsSchema;
export const UpdateBotNotificationSettingsResponse =
  botNotificationSettingsSchema;

export const voiceSessionSchema = z
  .object({
    id: z.string(),
    conversationId: z.string(),
    anchorMessageId: z.string().nullable(),
    startedAt: z.string(),
    endedAt: z.string(),
    transcript: z.array(z.unknown()),
    durationSeconds: z.number(),
    summary: z.string().nullable(),
    summaryStatus: z.enum(["ready", "failed"]),
  })
  .passthrough();

export const ListVoiceSessionsResponse = z.object({
  sessions: z.array(voiceSessionSchema),
  nextCursor: z.string().nullable(),
});
