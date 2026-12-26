import { bodyLimit } from "hono/body-limit";
import { sendDirectOutcome } from "../direct-context";
import { createDirectPluginSkillsService } from "../direct-skills";
import { MAX_SKILL_JSON_BODY_BYTES } from "../skill-marketplace-routes";
import type { PluginRouteContext } from "./context";

/** Writing and deleting skills — delegates directly to Layer 2 `direct-skills`. */
export function mountSkillRoutes(ctx: PluginRouteContext) {
  const service = createDirectPluginSkillsService(ctx);

  ctx.routes.post(
    "/skills",
    ctx.requireUser,
    bodyLimit({
      maxSize: MAX_SKILL_JSON_BODY_BYTES,
      onError: (context) =>
        context.json(
          { error: "Request body exceeds the maximum allowed size." },
          413,
        ),
    }),
    async (context) => {
      const body = (await context.req.json().catch(() => null)) as Record<
        string,
        unknown
      > | null;
      const slug = typeof body?.slug === "string" ? body.slug : "";
      return sendDirectOutcome(
        context,
        await service.upsertSkill(context.var.actor, slug, body ?? {}),
      );
    },
  );

  ctx.routes.delete("/skills/:slug", ctx.requireUser, async (context) =>
    sendDirectOutcome(
      context,
      await service.deleteSkill(context.var.actor, context.req.param("slug")),
      { ok: true },
    ),
  );
}
