import type { MiddlewareHandler } from "hono";
import { Hono } from "hono";
import type { AppVariables } from "../auth/guards";
import type { Database } from "../db/client";
import {
  contentDispositionFilename,
  createAttachmentService,
} from "./attachment-service";

export {
  type ClonedAttachment,
  cloneAttachmentsToChannel,
  type GeneratedAttachment,
  MAX_HANDOFF_ATTACHMENTS,
  saveGeneratedAttachment,
  validateAttachmentsForHandoff,
} from "./attachment-handoff";
export { contentDispositionFilename };
export {
  loadAttachmentForTurn,
  markAttachmentsSent,
  markChannelAttachmentsSent,
} from "./attachment-turn";
export {
  createChannelAttachmentRoutes,
  MAX_STAGED_ATTACHMENTS_PER_UPLOADER,
} from "./attachment-upload-routes";

export function createAttachmentRoutes(
  database: Database,
  requireUser: MiddlewareHandler<{ Variables: AppVariables }>,
): Hono<{ Variables: AppVariables }> {
  const routes = new Hono<{ Variables: AppVariables }>();
  const service = createAttachmentService(database);

  routes.get("/:id", requireUser, async (context) => {
    const result = await service.read(
      context.var.actor.id,
      context.req.param("id"),
      {
        method: context.req.method,
        ifNoneMatch: context.req.header("If-None-Match"),
      },
    );
    if (result.kind === "not_modified" || result.kind === "head") {
      return context.body(
        null,
        result.kind === "not_modified" ? 304 : 200,
        result.headers,
      );
    }
    if (result.kind === "body") {
      return context.body(result.bytes, 200, result.headers);
    }
    return context.json({ error: result.detail }, result.status);
  });

  routes.delete("/:id", requireUser, async (context) => {
    const result = await service.remove(
      context.var.actor.id,
      context.req.param("id"),
    );
    if (!result.ok) {
      return context.json({ error: result.detail }, result.status);
    }
    return context.body(null, 204);
  });

  return routes;
}
