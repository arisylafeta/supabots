import * as H from "../hc-client";
import type * as M from "../models";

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
export const listDeliveries = H.q1<H.Pg<"deliveries", M.Delivery>, H.Cp>(
  "/people",
  "/deliveries",
);
export const listDestinations = H.q1<H.Pg<"destinations", M.Destination>, H.Cp>(
  "/people",
  "/destinations",
);
export const listDevices = H.q1<H.Pg<"devices", M.Device>, H.Cp>(
  "/people",
  "/devices",
);
export const listNotificationTransports = H.q0<
  H.Pg<"notificationTransports", M.NotificationTransportOption>,
  H.Cp
>("/notification-transports");
export const listVoiceSessions = H.q1<M.VoiceSessionPage>(
  "/conversations",
  "/voice-sessions",
);
export const recordAppError = H.p0<M.AppError>("/app-errors");
export const recordNudgeEvent = H.p0<M.NudgeEvent>("/nudge-events");
export const recordProductEvent = H.p0<M.ProductEvent>("/product-events");
export const saveVoiceSession = H.p1<
  {
    id: string;
    anchorMessageId: string | null;
    startedAt: string;
    endedAt: string;
    transcript: M.VoiceTranscriptEntry[];
  },
  { session: M.VoiceSession; notice?: string }
>("/conversations", "/voice-sessions");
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
