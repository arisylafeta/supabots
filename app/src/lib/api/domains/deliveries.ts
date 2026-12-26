import type { VoiceTelemetryRoutes } from "@server-routes/voice-telemetry.routes";
import * as H from "../hc-client";
import type * as M from "../models";

const V = H.hcFactory((b, i) => H.hc<VoiceTelemetryRoutes>(b, i));

export const listVoiceSessions = V.asQ1<M.VoiceSessionPage>(
  (c, conversationId, query) =>
    c.conversations[":conversationId"]["voice-sessions"].$get({
      param: { conversationId },
      query,
    }),
);
export const saveVoiceSession = V.asB1<
  {
    id: string;
    anchorMessageId: string | null;
    startedAt: string;
    endedAt: string;
    transcript: M.VoiceTranscriptEntry[];
  },
  { session: M.VoiceSession; notice?: string }
>((c, conversationId, json, o) =>
  c.conversations[":conversationId"]["voice-sessions"].$post(
    { param: { conversationId }, json },
    o,
  ),
);
export const recordAppError = V.b0((c, json: M.AppError, o) =>
  c["app-errors"].$post({ json }, o),
);
export const recordNudgeEvent = V.b0((c, json: M.NudgeEvent, o) =>
  c["nudge-events"].$post({ json }, o),
);
export const recordProductEvent = V.b0((c, json: M.ProductEvent, o) =>
  c["product-events"].$post({ json }, o),
);

export const confirmPhoneDestination = H.p1<
  { verificationId: string; code: string },
  H.Wr<"destination", M.Destination>
>("/people", "/destinations/confirm-phone");
export const deleteDestination = H.d2("/people", "/destinations");
export const deleteDevice = H.d2("/people", "/devices");
export const getNotificationSettings = H.g1<H.Wr<"routing", M.UpdateRouting>>(
  "/people",
  "/notification-settings",
);
export const linkChatDestination = H.p1<
  { platform: "slack" | "teams"; conversationId: string; botId: string },
  {
    platform: "slack" | "teams";
    code: string;
    command: string;
    expiresAt: string;
  }
>("/people", "/destinations/link-chat");
export const listDeliveries = H.q1<H.Pg<"deliveries", M.Delivery>>(
  "/people",
  "/deliveries",
);
export const listDestinations = H.q1<H.Pg<"destinations", M.Destination>>(
  "/people",
  "/destinations",
);
export const listDevices = H.q1<H.Pg<"devices", M.Device>>(
  "/people",
  "/devices",
);
export const listNotificationTransports = H.q0<
  H.Pg<"notificationTransports", M.NotificationTransportOption>
>("/notification-transports");
export const updateBotNotificationSettings = H.k2<
  { notify: "all" | "needs_input" | "none" },
  { botId: string; notify: "all" | "needs_input" | "none" }
>("/people", "/bot-notification-settings");
export const updateNotificationSettings = H.k1<
  H.Wr<"routing", M.UpdateNotificationSettingsRequestRouting>,
  H.Wr<"routing", M.UpdateRouting>
>("/people", "/notification-settings");
export const verifyPhoneDestination = H.p1<
  { phone: string; conversationId: string; botId: string },
  { verificationId: string; expiresAt: string }
>("/people", "/destinations/verify-phone");
