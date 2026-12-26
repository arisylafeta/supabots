import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AppVariables } from "../auth/guards";
import {
  createDirectVoiceService,
  type VoiceSessionServices,
} from "./direct-service";

export type { VoiceSessionServices };

/** Mounted beneath the voice router's authentication middleware, independently of live voice config. */
export function createVoiceSessionRoutes(services?: VoiceSessionServices) {
  const app = new Hono<{ Variables: AppVariables }>();
  const voice = createDirectVoiceService({ sessions: services });

  app.use("*", async (context, next) => {
    context.header("Cache-Control", "no-store");
    await next();
  });

  app.get("/", async (context) => {
    const channelId = context.req.query("channelId");
    const cursor = context.req.query("cursor");
    if (channelId === undefined) {
      const limitParam = context.req.query("limit");
      const limit = limitParam === undefined ? undefined : Number(limitParam);
      if (limit !== undefined && !Number.isInteger(limit)) {
        return context.json(
          { error: "A whole-number limit is required." },
          400,
        );
      }
      const res = await voice.listAllSessions(context.var.actor, {
        ...(limit === undefined ? {} : { limit }),
        ...(cursor ? { cursor } : {}),
      });
      return res.ok
        ? context.json(res.data)
        : context.json({ error: res.detail }, res.status);
    }
    const res = await voice.listSessions(context.var.actor, channelId, cursor);
    return res.ok
      ? context.json(res.data)
      : context.json({ error: res.detail }, res.status);
  });

  app.post(
    "/",
    bodyLimit({
      maxSize: 512 * 1024,
      onError: (context) =>
        context.json({ error: "Voice transcript is too large." }, 413),
    }),
    async (context) => {
      if (context.req.header("x-openbot-voice") !== "1") {
        return context.json({ error: "Invalid voice request." }, 403);
      }
      if (
        context.req.header("content-type")?.split(";")[0]?.trim() !==
        "application/json"
      ) {
        return context.json(
          { error: "A JSON voice session is required." },
          400,
        );
      }
      const raw = (await context.req.json().catch(() => null)) as Record<
        string,
        unknown
      > | null;
      const channelId =
        typeof raw?.channelId === "string" ? raw.channelId : "";
      const res = await voice.saveSession(
        context.var.actor,
        channelId,
        raw ?? {},
      );
      if (!res.ok) {
        if (res.retryAfter) context.header("Retry-After", res.retryAfter);
        return context.json(
          { error: res.detail, ...(res.extra ?? {}) },
          res.status,
        );
      }
      return context.json(res.data);
    },
  );

  return app;
}
