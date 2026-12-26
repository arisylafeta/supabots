import { MAX_IMAGE_BYTES } from "@openbot/shared/attachments";
import {
  DICTATION_TIMEOUT_MS,
  dictationExtension,
  dictationMediaType,
  MAX_DICTATION_BYTES,
} from "@openbot/shared/dictation";
import { bodyLimit } from "hono/body-limit";
import type { AttachmentService } from "../../channels/attachment-service";
import type { ChannelStore } from "../../channels/channel-types";
import type { ThreadIdentity } from "../../channels/thread-identity";
import type { DeploymentConfig } from "../../config";
import {
  createTranscriptionProvider,
  TranscriptionError,
} from "../../dictation/provider";
import * as O from "../org";

const route = O.tagOp("Conversations");

export interface AttachmentsRouteDeps {
  config: { transcription?: DeploymentConfig["transcription"] };
  attachments?: AttachmentService;
  threadIdentity?: ThreadIdentity;
  channelStore?: Pick<ChannelStore, "list">;
}

/** Org-scoped Attachments, Conversation Threads & Audio Transcription routes (6 chained routes). */
export function createAttachmentsRoutes(deps: AttachmentsRouteDeps) {
  const provider = deps.config.transcription
    ? createTranscriptionProvider(deps.config.transcription)
    : undefined;
  const activeDictations = new Set<string>();

  return O.orgFactory
    .createApp()
    .post(
      "/conversations/:conversationId/attachments",
      route("uploadConversationAttachment", 201),
      bodyLimit({
        maxSize: MAX_IMAGE_BYTES + 64 * 1024,
        onError: (c) =>
          O.problem(
            c,
            413,
            "Attachment upload exceeds the maximum allowed size.",
            {
              code: "payload_too_large",
            },
          ),
      }),
      async (c) => {
        if (!deps.attachments)
          return O.problem(c, 503, "Attachment uploads are not configured.");
        const res = await deps.attachments.upload(
          c.var.actor.id,
          c.req.param("conversationId"),
          await c.req.raw.formData().catch(() => null),
        );
        return res.ok
          ? c.json(res.data, 201)
          : O.problem(c, res.status, res.detail);
      },
    )
    .get(
      "/attachments/:attachmentId",
      route("getAttachment", {
        responseContentType: "application/octet-stream",
      }),
      async (c) => {
        if (!deps.attachments) return O.problem(c, 404, "No such attachment.");
        const res = await deps.attachments.read(
          c.var.actor.id,
          c.req.param("attachmentId"),
          {
            method: c.req.method,
            ifNoneMatch: c.req.header("if-none-match"),
          },
        );
        if (res.kind === "error") return O.problem(c, res.status, res.detail);
        if (res.kind === "not_modified")
          return new Response(null, { status: 304, headers: res.headers });
        if (res.kind === "head")
          return new Response(null, { status: 200, headers: res.headers });
        return new Response(new Uint8Array(res.bytes), {
          status: 200,
          headers: res.headers,
        });
      },
    )
    .delete(
      "/attachments/:attachmentId",
      route("deleteAttachment", 204),
      async (c) => {
        if (!deps.attachments) return O.problem(c, 404, "No such attachment.");
        const res = await deps.attachments.remove(
          c.var.actor.id,
          c.req.param("attachmentId"),
        );
        return res.ok
          ? c.body(null, 204)
          : O.problem(c, res.status, res.detail);
      },
    )
    .post(
      "/conversation-threads",
      route("createConversationThread", 201),
      (c) =>
        deps.threadIdentity
          ? c.json({ threadId: deps.threadIdentity.mint() }, 201)
          : O.problem(c, 503, "Conversation threads are not configured."),
    )
    .get(
      "/conversation-threads/:threadId",
      route("getConversationThread"),
      async (c) => {
        const threadId = c.req.param("threadId");
        const page = deps.channelStore
          ? await deps.channelStore.list(c.var.actor, { limit: 200 })
          : { channels: [] };
        return c.json(
          {
            threadId,
            known: page.channels.some((ch) => ch.threadId === threadId),
          },
          200,
        );
      },
    )
    .post(
      "/transcriptions",
      route("createTranscription"),
      bodyLimit({
        maxSize: 25 * 1024 * 1024,
        onError: (c) =>
          O.problem(c, 413, "Audio upload exceeds the maximum allowed size.", {
            code: "payload_too_large",
          }),
      }),
      async (c) => {
        if (!provider) {
          return O.problem(
            c,
            503,
            "Dictation isn't set up yet. Ask an admin to turn it on.",
          );
        }
        const actorId = c.var.actor.id;
        if (activeDictations.has(actorId) || activeDictations.size >= 8) {
          return O.problem(
            c,
            429,
            "A transcription is already running. Try again in a moment.",
          );
        }
        activeDictations.add(actorId);
        try {
          const file = (await c.req.raw.formData().catch(() => null))?.get(
            "file",
          );
          if (!(file instanceof File) || !file.size) {
            return O.problem(c, 400, "An audio recording is required.");
          }
          if (file.size > MAX_DICTATION_BYTES) {
            return O.problem(c, 413, "Recordings must be smaller than 10 MiB.");
          }
          const mediaType = dictationMediaType(file.type);
          const ext = dictationExtension(mediaType);
          if (!ext) {
            return O.problem(
              c,
              415,
              "This recording format is not supported. Use WebM, MP4, or WAV audio.",
            );
          }
          const signal = AbortSignal.any([
            c.req.raw.signal,
            AbortSignal.timeout(DICTATION_TIMEOUT_MS),
          ]);
          c.header("Cache-Control", "no-store");
          const text = await provider.transcribe(
            new File([file], `recording.${ext}`, { type: mediaType }),
            signal,
          );
          return text
            ? c.json({ text }, 200)
            : O.problem(c, 422, "No speech was detected. Try recording again.");
        } catch (error) {
          if (c.req.raw.signal.aborted) {
            return O.problem(
              c,
              504,
              "Transcription timed out or was cancelled. Try again.",
            );
          }
          return O.problem(
            c,
            502,
            error instanceof TranscriptionError
              ? error.message
              : "Couldn't reach the transcription service. Try again.",
          );
        } finally {
          activeDictations.delete(actorId);
        }
      },
    );
}

export type AttachmentsRoutes = ReturnType<typeof createAttachmentsRoutes>;
