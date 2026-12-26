import { z } from "zod";
import type { AuthenticatedActor } from "../../auth/types";
import * as O from "../org";
import type { BotDto, UpdateBotResponseDto } from "../schemas";
import * as S from "../schemas";

const route = O.tagOp("Bots");
const listBotsQuery = z.object({
  hidden: z.string().optional(),
  scope: z.string().optional(),
  cursor: z.string().optional(),
  limit: z.string().optional(),
});

export type BotOpOutcome<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly status: O.ProblemStatusCode;
      readonly detail: string;
      readonly extra?: Record<string, unknown>;
    };

export interface BotsOpsPort {
  list(
    actor: AuthenticatedActor,
    hidden: boolean,
  ): Promise<BotOpOutcome<readonly BotDto[]>>;
  get(actor: AuthenticatedActor, id: string): Promise<BotOpOutcome<BotDto>>;
  create(
    actor: AuthenticatedActor,
    rawBody: unknown,
  ): Promise<BotOpOutcome<BotDto>>;
  update(
    actor: AuthenticatedActor,
    id: string,
    rawBody: unknown,
  ): Promise<BotOpOutcome<UpdateBotResponseDto>>;
  updateAvatar(
    actor: AuthenticatedActor,
    id: string,
    rawBody: unknown,
  ): Promise<BotOpOutcome<BotDto>>;
  duplicate(
    actor: AuthenticatedActor,
    id: string,
  ): Promise<BotOpOutcome<BotDto>>;
  remove(actor: AuthenticatedActor, id: string): Promise<BotOpOutcome<null>>;
  toggleFlag(
    actor: AuthenticatedActor,
    id: string,
    kind: "hidden" | "pinned",
    value: boolean,
    returnBot: boolean,
  ): Promise<BotOpOutcome<BotDto | null>>;
}

export interface BotsRouteDeps {
  botOps?: BotsOpsPort | null;
}

/** Org-scoped `/bots/*` CRUD, visibility & avatar routes (11 chained routes). */
export function createBotsRoutes(deps: BotsRouteDeps) {
  const ops = deps.botOps ?? null;
  const noBots = (c: O.OrgContext) =>
    O.problem(c, 503, "Bots are not available on this deployment.");
  const failOf = (
    c: O.OrgContext,
    r: Extract<BotOpOutcome<never>, { ok: false }>,
  ) => O.problem(c, r.status, r.detail, r.extra ? { extra: r.extra } : {});

  const toggle = (
    c: O.OrgContext,
    kind: "hidden" | "pinned",
    value: boolean,
  ) => {
    if (!ops) return Promise.resolve(noBots(c));
    return ops
      .toggleFlag(c.var.actor, c.req.param("botId") ?? "", kind, value, true)
      .then((r) =>
        !r.ok
          ? failOf(c, r)
          : r.data
            ? c.json({ bot: r.data }, 200)
            : O.notFound(c, "Couldn't find that Bot."),
      );
  };

  return O.orgFactory
    .createApp()
    .get(
      "/bots",
      route.list("listBots", "bots", S.botSchema, listBotsQuery),
      async (c) => {
        if (!ops) return noBots(c);
        const r = await ops.list(c.var.actor, c.req.query("hidden") === "true");
        return r.ok ? O.page(c, "bots", [...r.data]) : failOf(c, r);
      },
    )
    .post(
      "/bots",
      route("createBot", 201, S.createBotInputSchema, S.botResponseSchema),
      async (c) => {
        if (!ops) return noBots(c);
        const r = await ops.create(c.var.actor, await O.readJsonObject(c));
        return r.ok ? c.json({ bot: r.data }, 201) : failOf(c, r);
      },
    )
    .get("/bots/:botId", route("getBot", S.botResponseSchema), async (c) => {
      if (!ops) return noBots(c);
      const r = await ops.get(c.var.actor, c.req.param("botId"));
      return r.ok ? c.json({ bot: r.data }, 200) : failOf(c, r);
    })
    .patch(
      "/bots/:botId",
      route("updateBot", S.createBotInputSchema, S.updateBotResponseSchema),
      async (c) => {
        if (!ops) return noBots(c);
        const r = await ops.update(
          c.var.actor,
          c.req.param("botId"),
          await O.readJsonObject(c),
        );
        return r.ok ? c.json(r.data, 200) : failOf(c, r);
      },
    )
    .patch(
      "/bots/:botId/avatar",
      route(
        "updateBotAvatar",
        S.updateBotAvatarInputSchema,
        S.botResponseSchema,
      ),
      async (c) => {
        if (!ops) return noBots(c);
        const r = await ops.updateAvatar(
          c.var.actor,
          c.req.param("botId"),
          await O.readJsonObject(c),
        );
        return r.ok ? c.json({ bot: r.data }, 200) : failOf(c, r);
      },
    )
    .delete("/bots/:botId", route("deleteBot", 204), async (c) => {
      if (!ops) return noBots(c);
      const r = await ops.remove(c.var.actor, c.req.param("botId"));
      return r.ok ? c.body(null, 204) : failOf(c, r);
    })
    .post(
      "/bots/:botId/duplicate",
      route("duplicateBot", { status: 201, res: S.botResponseSchema }),
      async (c) => {
        if (!ops) return noBots(c);
        const r = await ops.duplicate(c.var.actor, c.req.param("botId"));
        return r.ok ? c.json({ bot: r.data }, 201) : failOf(c, r);
      },
    )
    .post("/bots/:botId/hide", route("hideBot", S.botResponseSchema), (c) =>
      toggle(c, "hidden", true),
    )
    .post("/bots/:botId/unhide", route("unhideBot", S.botResponseSchema), (c) =>
      toggle(c, "hidden", false),
    )
    .post("/bots/:botId/pin", route("pinBot", S.botResponseSchema), (c) =>
      toggle(c, "pinned", true),
    )
    .post("/bots/:botId/unpin", route("unpinBot", S.botResponseSchema), (c) =>
      toggle(c, "pinned", false),
    );
}

export type BotsRoutes = ReturnType<typeof createBotsRoutes>;
