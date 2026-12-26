import { z } from "zod";
import type { AuthenticatedActor } from "../../auth/types";
import * as O from "../org";

const route = O.tagOp("Bots");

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
  ): Promise<BotOpOutcome<readonly unknown[]>>;
  get(actor: AuthenticatedActor, id: string): Promise<BotOpOutcome<unknown>>;
  create(
    actor: AuthenticatedActor,
    rawBody: unknown,
  ): Promise<BotOpOutcome<unknown>>;
  update(
    actor: AuthenticatedActor,
    id: string,
    rawBody: unknown,
  ): Promise<BotOpOutcome<Record<string, unknown>>>;
  updateAvatar(
    actor: AuthenticatedActor,
    id: string,
    rawBody: unknown,
  ): Promise<BotOpOutcome<unknown>>;
  duplicate(
    actor: AuthenticatedActor,
    id: string,
  ): Promise<BotOpOutcome<unknown>>;
  remove(actor: AuthenticatedActor, id: string): Promise<BotOpOutcome<null>>;
  toggleFlag(
    actor: AuthenticatedActor,
    id: string,
    kind: "hidden" | "pinned",
    value: boolean,
    returnBot: boolean,
  ): Promise<BotOpOutcome<unknown>>;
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
      .then((r) => (r.ok ? c.json({ bot: r.data }, 200) : failOf(c, r)));
  };

  return O.orgFactory
    .createApp()
    .get(
      "/bots",
      route("listBots", {
        querySchema: z.object({
          hidden: z.string().optional(),
          scope: z.string().optional(),
        }),
      }),
      async (c) => {
        if (!ops) return noBots(c);
        const r = await ops.list(c.var.actor, c.req.query("hidden") === "true");
        return r.ok
          ? c.json({ bots: r.data, nextCursor: null }, 200)
          : failOf(c, r);
      },
    )
    .post("/bots", route("createBot", 201), async (c) => {
      if (!ops) return noBots(c);
      const r = await ops.create(c.var.actor, await O.readJsonObject(c));
      return r.ok ? c.json({ bot: r.data }, 201) : failOf(c, r);
    })
    .get("/bots/:botId", route("getBot"), async (c) => {
      if (!ops) return noBots(c);
      const r = await ops.get(c.var.actor, c.req.param("botId"));
      return r.ok ? c.json({ bot: r.data }, 200) : failOf(c, r);
    })
    .patch("/bots/:botId", route("updateBot"), async (c) => {
      if (!ops) return noBots(c);
      const r = await ops.update(
        c.var.actor,
        c.req.param("botId"),
        await O.readJsonObject(c),
      );
      return r.ok ? c.json(r.data, 200) : failOf(c, r);
    })
    .patch("/bots/:botId/avatar", route("updateBotAvatar"), async (c) => {
      if (!ops) return noBots(c);
      const r = await ops.updateAvatar(
        c.var.actor,
        c.req.param("botId"),
        await O.readJsonObject(c),
      );
      return r.ok ? c.json({ bot: r.data }, 200) : failOf(c, r);
    })
    .delete("/bots/:botId", route("deleteBot", 204), async (c) => {
      if (!ops) return noBots(c);
      const r = await ops.remove(c.var.actor, c.req.param("botId"));
      return r.ok ? c.body(null, 204) : failOf(c, r);
    })
    .post("/bots/:botId/duplicate", route("duplicateBot", 201), async (c) => {
      if (!ops) return noBots(c);
      const r = await ops.duplicate(c.var.actor, c.req.param("botId"));
      return r.ok ? c.json({ bot: r.data }, 201) : failOf(c, r);
    })
    .post("/bots/:botId/hide", route("hideBot"), (c) =>
      toggle(c, "hidden", true),
    )
    .post("/bots/:botId/unhide", route("unhideBot"), (c) =>
      toggle(c, "hidden", false),
    )
    .post("/bots/:botId/pin", route("pinBot"), (c) => toggle(c, "pinned", true))
    .post("/bots/:botId/unpin", route("unpinBot"), (c) =>
      toggle(c, "pinned", false),
    );
}

export type BotsRoutes = ReturnType<typeof createBotsRoutes>;
