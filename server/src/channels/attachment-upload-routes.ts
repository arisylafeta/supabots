import type { MiddlewareHandler } from "hono";
import { Hono } from "hono";
import type { AppVariables } from "../auth/guards";
import type { Database } from "../db/client";
import {
  createAttachmentService,
  MAX_STAGED_ATTACHMENTS_PER_UPLOADER,
} from "./attachment-service";

export { MAX_STAGED_ATTACHMENTS_PER_UPLOADER };

export function createChannelAttachmentRoutes(
  database: Database,
  requireUser: MiddlewareHandler<{ Variables: AppVariables }>,
): Hono<{ Variables: AppVariables }> {
  const routes = new Hono<{ Variables: AppVariables }>();
  const service = createAttachmentService(database);

  routes.post("/:channelId/attachments", requireUser, async (context) => {
    const formData = await context.req.formData().catch(() => null);
    const result = await service.upload(
      context.var.actor.id,
      context.req.param("channelId"),
      formData,
    );
    if (!result.ok) {
      return context.json({ error: result.detail }, result.status);
    }
    return context.json(result.data, 201);
  });

  return routes;
}
