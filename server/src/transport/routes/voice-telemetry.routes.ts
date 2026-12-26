import { z } from "zod";
import type { AuthenticatedActor } from "../../auth/types";
import * as O from "../org";
import * as S from "../schemas";

const r1 = O.tagOp("Voice");
const r2 = O.tagOp("Product events");

const voiceConfigRes = z.object({
  transport: z.enum(["webrtc", "websocket"]),
});
const startCallReq = z.object({ sdp: S.so });
const voiceSessionSchema = z.object({
  id: S.s,
  conversationId: S.s,
  startedAt: S.so,
  endedAt: S.sno,
  summary: S.sno,
  transcript: z.array(S.rec).optional(),
});

const toVoiceSession = (row: object) => {
  const { channelId, ...rest } = row as Record<string, unknown>;
  return { ...rest, conversationId: String(channelId ?? "") };
};

export interface VoiceServicePort {
  getConfiguration(): O.ServiceResultLike<{
    transport: "webrtc" | "websocket";
  }>;
  startCall(
    actor: AuthenticatedActor,
    conversationId: string,
    body: { sdp?: unknown } | null,
    signal: AbortSignal,
  ): Promise<O.ServiceResultLike<Record<string, unknown>>>;
  listSessions(
    actor: AuthenticatedActor,
    conversationId: string,
    cursor?: string,
  ): Promise<
    O.ServiceResultLike<{
      sessions: readonly object[];
      nextCursor: string | null;
    }>
  >;
  saveSession(
    actor: AuthenticatedActor,
    conversationId: string,
    body: Record<string, unknown>,
  ): Promise<O.ServiceResultLike<{ session: object }>>;
}

export interface VoiceTelemetryRouteDeps {
  voiceService: VoiceServicePort;
}

/** Org-scoped Voice Calls, Voice Sessions & Product Events routes (7 chained routes). */
export function createVoiceTelemetryRoutes(deps: VoiceTelemetryRouteDeps) {
  const voice = deps.voiceService;
  const acceptEvent = async (c: O.OrgContext) => {
    const body = await O.readJsonBody(c);
    return !body || typeof body !== "object" || Array.isArray(body)
      ? O.badRequest(c, "Supply the event as a JSON object.", "invalid_event")
      : c.body(null, 204);
  };

  return O.orgFactory
    .createApp()
    .get(
      "/voice-configuration",
      r1("getVoiceConfiguration", voiceConfigRes),
      (c) => {
        const res = voice.getConfiguration();
        return res.ok
          ? c.json(res.data, 200)
          : O.problem(
              c,
              res.status,
              res.detail ?? res.error ?? "Voice unavailable.",
              res.code ?? "voice_not_configured",
            );
      },
    )
    .post(
      "/conversations/:conversationId/voice-calls",
      r1("startVoiceCall", startCallReq, S.rec),
      async (c) =>
        O.replyOutcome(
          c,
          await voice.startCall(
            c.var.actor,
            c.req.param("conversationId"),
            await O.readJsonObject(c),
            c.req.raw.signal,
          ),
        ),
    )
    .get(
      "/conversations/:conversationId/voice-sessions",
      r1.list(
        "listVoiceSessions",
        S.pageSchema("sessions", voiceSessionSchema),
        z.object({ cursor: S.so }),
      ),
      async (c) =>
        O.replyOutcome(
          c,
          await voice.listSessions(
            c.var.actor,
            c.req.param("conversationId"),
            c.req.query("cursor"),
          ),
          (d) => ({
            sessions: d.sessions.map(toVoiceSession),
            nextCursor: d.nextCursor ?? null,
          }),
        ),
    )
    .post(
      "/conversations/:conversationId/voice-sessions",
      r1(
        "saveVoiceSession",
        S.rec,
        S.wrapSchema("session", voiceSessionSchema),
      ),
      async (c) =>
        O.replyOutcome(
          c,
          await voice.saveSession(
            c.var.actor,
            c.req.param("conversationId"),
            (await O.readJsonObject(c)) ?? {},
          ),
          (d) => ({ session: toVoiceSession(d.session) }),
        ),
    )
    .post("/product-events", r2("recordProductEvent", 204, S.rec), acceptEvent)
    .post(
      "/app-errors",
      r2("recordAppError", 204, S.clientErrorInputSchema),
      acceptEvent,
    )
    .post("/nudge-events", r2("recordNudgeEvent", 204, S.rec), acceptEvent);
}

export type VoiceTelemetryRoutes = ReturnType<
  typeof createVoiceTelemetryRoutes
>;
