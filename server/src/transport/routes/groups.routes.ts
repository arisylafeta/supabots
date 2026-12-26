import { MAX_IMAGE_BYTES } from "@openbot/shared/attachments";
import {
  DICTATION_TIMEOUT_MS,
  dictationExtension,
  dictationMediaType,
  MAX_DICTATION_BYTES,
} from "@openbot/shared/dictation";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import {
  type GroupConversations,
  GroupNotFoundError,
  GroupRefusedError,
} from "../../channels/group";
import {
  createTranscriptionProvider,
  TranscriptionError,
} from "../../dictation/provider";
import type { TransportDeps } from "../deps";
import * as O from "../org";

const route = O.tagOp("Conversations");
const listMessagesQuery = z.object({ botId: z.string().optional() });
const C = "/conversations/:conversationId";

/** Group conversation members, messages, attachments, threads & dictation (11 chained routes). Wraps `channels/group.ts`. */
export function createGroupsTransportRoutes(deps: TransportDeps) {
  const groups = deps.coworker?.groups;
  const provider = deps.config.transcription
    ? createTranscriptionProvider(deps.config.transcription)
    : undefined;
  const activeDictations = new Set<string>();

  async function run<R, M>(
    c: O.OrgContext,
    fn: (g: GroupConversations) => Promise<R>,
    onMissing: () => M,
  ) {
    if (!groups) return onMissing();
    try {
      return await fn(groups);
    } catch (error) {
      if (error instanceof GroupNotFoundError)
        return O.notFound(c, error.message);
      if (error instanceof GroupRefusedError || error instanceof z.ZodError)
        return O.badRequest(c, error.message);
      throw error;
    }
  }
  const notFound = (c: O.OrgContext) =>
    O.notFound(c, "That group conversation was not found.");
  const unconfigured = (c: O.OrgContext) =>
    O.problem(c, 503, "Group conversations are not configured.");
  const limitErr = (msg: string) => (c: O.OrgContext) =>
    O.problem(c, 413, msg, "payload_too_large");

  return O.orgFactory
    .createApp()
    .get(`${C}/members`, route("listConversationMembers"), (c) =>
      run(
        c,
        async (g) => {
          const data = await g.list(
            c.var.actor.id,
            c.req.param("conversationId"),
          );
          return O.page(c, "members", [
            ...(data.bots ?? []).map((b) => ({
              kind: "bot" as const,
              id: b.id,
              name: b.name,
            })),
            ...(data.people ?? []).map((p) => ({
              kind: "person" as const,
              id: p.userId,
              name: p.name ?? null,
              email: p.email,
              creator: Boolean(p.creator),
            })),
          ]);
        },
        () => notFound(c),
      ),
    )
    .post(`${C}/members`, route("addConversationMember", 201), (c) =>
      run(
        c,
        async (g) => {
          const added = await g.addMember(
            c.var.actor.id,
            c.req.param("conversationId"),
            await O.readJsonObject(c),
          );
          return c.json({ personId: added.userId }, 201);
        },
        () => unconfigured(c),
      ),
    )
    .delete(
      `${C}/members/:memberId`,
      route("removeConversationMember", 204),
      (c) =>
        run(
          c,
          async (g) => {
            await g.removeMember(
              c.var.actor.id,
              c.req.param("conversationId"),
              c.req.param("memberId"),
            );
            return c.body(null, 204);
          },
          () => notFound(c),
        ),
    )
    .get(
      `${C}/messages`,
      route("listConversationMessages", { querySchema: listMessagesQuery }),
      (c) =>
        run(
          c,
          async (g) => {
            const data = await g.list(
              c.var.actor.id,
              c.req.param("conversationId"),
            );
            const messages = (data.messages ?? [])
              .map((msg) => {
                const { ownerUserId, agentId, personId, botId, role, ...rest } =
                  msg as Record<string, unknown>;
                const resolvedBotId =
                  botId !== undefined ? botId : (agentId ?? null);
                return {
                  ...rest,
                  personId:
                    personId !== undefined ? personId : (ownerUserId ?? null),
                  botId: resolvedBotId,
                  role: role ?? (resolvedBotId ? "bot" : "person"),
                };
              })
              .reverse();
            return O.page(c, "messages", messages);
          },
          () => notFound(c),
        ),
    )
    .post(`${C}/messages`, route("sendConversationMessage", 202), (c) =>
      run(
        c,
        async (g) => {
          const body = await O.readJsonObject(c);
          if (!body)
            return O.badRequest(c, "Message payload must be a JSON object.");
          const agentId = body.botId !== undefined ? body.botId : body.agentId;
          return c.json(
            await g.send(c.var.actor.id, c.req.param("conversationId"), {
              id: body.id,
              ...(body.text !== undefined ? { text: body.text } : {}),
              ...(agentId !== undefined ? { agentId } : {}),
              ...(body.attachments !== undefined
                ? { attachments: body.attachments }
                : {}),
            }),
            202,
          );
        },
        () => unconfigured(c),
      ),
    )
    .post(
      `${C}/attachments`,
      route("uploadConversationAttachment", 201),
      bodyLimit({
        maxSize: MAX_IMAGE_BYTES + 64 * 1024,
        onError: limitErr(
          "Attachment upload exceeds the maximum allowed size.",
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
        if (!deps.attachments) return O.notFound(c, "No such attachment.");
        const res = await deps.attachments.read(
          c.var.actor.id,
          c.req.param("attachmentId"),
          { method: c.req.method, ifNoneMatch: c.req.header("if-none-match") },
        );
        if (res.kind === "error") return O.problem(c, res.status, res.detail);
        if (res.kind === "not_modified")
          return new Response(null, { status: 304, headers: res.headers });
        return new Response(
          res.kind === "head" ? null : new Uint8Array(res.bytes),
          { status: 200, headers: res.headers },
        );
      },
    )
    .delete(
      "/attachments/:attachmentId",
      route("deleteAttachment", 204),
      async (c) => {
        if (!deps.attachments) return O.notFound(c, "No such attachment.");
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
        onError: limitErr("Audio upload exceeds the maximum allowed size."),
      }),
      async (c) => {
        if (!provider)
          return O.problem(
            c,
            503,
            "Dictation isn't set up yet. Ask an admin to turn it on.",
          );
        const actorId = c.var.actor.id;
        if (activeDictations.has(actorId) || activeDictations.size >= 8)
          return O.problem(
            c,
            429,
            "A transcription is already running. Try again in a moment.",
          );
        activeDictations.add(actorId);
        try {
          const file = (await c.req.raw.formData().catch(() => null))?.get(
            "file",
          );
          if (!(file instanceof File) || !file.size)
            return O.badRequest(c, "An audio recording is required.");
          if (file.size > MAX_DICTATION_BYTES)
            return O.problem(c, 413, "Recordings must be smaller than 10 MiB.");
          const mediaType = dictationMediaType(file.type);
          const ext = dictationExtension(mediaType);
          if (!ext)
            return O.problem(
              c,
              415,
              "This recording format is not supported. Use WebM, MP4, or WAV audio.",
            );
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
          return c.req.raw.signal.aborted
            ? O.problem(
                c,
                504,
                "Transcription timed out or was cancelled. Try again.",
              )
            : O.problem(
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

export type GroupsTransportRoutes = ReturnType<
  typeof createGroupsTransportRoutes
>;
