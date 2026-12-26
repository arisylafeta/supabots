import { z } from "zod";
import { readEnterpriseProactiveUsage } from "../../admin/enterprise-service";
import { lastRunOf } from "../../proactive/routes";
import {
  ProactiveConflictError,
  ProactiveNotFoundError,
  ProactiveRefusedError,
  type ProactiveSetting,
  type ProactiveSuggestion,
} from "../../proactive/types";
import type { TransportDeps } from "../deps";
import * as O from "../org";

const route = O.tagOp("Check-ins");
const CREATE_KEYS = [
  "botId",
  "conversationId",
  "focus",
  "subject",
  "sourceLink",
  "intervalMinutes",
  "enabled",
] as const;
const RENAME: Record<string, string> = {
  botId: "agentId",
  conversationId: "channelId",
};

const toCheckIn = (
  {
    agentId,
    channelId,
    ownerUserId: _o,
    threadId: _t,
    ...rest
  }: ProactiveSetting,
  lastRun: ReturnType<typeof lastRunOf> = null,
) => ({
  ...rest,
  botId: agentId,
  conversationId: channelId,
  lastRun,
});
const toItem = ({
  agentId,
  settingId,
  ownerUserId: _o,
  runId: _r,
  dedupeKey: _d,
  ...rest
}: ProactiveSuggestion) => ({
  ...rest,
  botId: agentId,
  checkInId: settingId,
});
const mapErr = (c: O.OrgContext, err: unknown) =>
  err instanceof ProactiveNotFoundError
    ? O.notFound(c, err.message)
    : err instanceof ProactiveRefusedError
      ? O.badRequest(c, err.message)
      : err instanceof ProactiveConflictError
        ? O.problem(c, 409, err.message)
        : O.problem(c, 503, "Check-ins aren't available right now. Try again.");

/** Org-scoped Check-ins & Check-in Items routes (9 chained routes). */
export function createCheckInsRoutes(deps: TransportDeps) {
  const proactive = deps.coworker?.proactive;
  const run = O.svcRunner(
    proactive,
    "Check-ins aren't available on this deployment.",
    mapErr,
  );

  return O.orgFactory
    .createApp()
    .get("/check-ins", route("listCheckIns"), (c) =>
      !proactive
        ? c.json(
            {
              checkIns: [] as ReturnType<typeof toCheckIn>[],
              allowed: false,
              nextCursor: null as string | null,
            },
            200,
          )
        : run(c, async (p) => {
            const [settings, runs, allowed] = await Promise.all([
              p.store.list(c.var.actor.id),
              p.store.latestRuns(c.var.actor.id),
              p.engine.allowed(c.var.actor.id),
            ]);
            return c.json(
              {
                checkIns: settings.map((s) =>
                  toCheckIn(s, lastRunOf(runs.get(s.id))),
                ),
                allowed: Boolean(allowed),
                nextCursor: null as string | null,
              },
              200,
            );
          }),
    )
    .post(
      "/check-ins",
      route("createCheckIn", {
        querySchema: z.object({ refuseExisting: z.string().optional() }),
        responseStatus: 201,
      }),
      (c) =>
        run(c, async (p) => {
          const body = await O.readJsonObject(c);
          const payload: Record<string, unknown> = {};
          for (const k of CREATE_KEYS)
            if (body?.[k] !== undefined) payload[RENAME[k] ?? k] = body[k];
          const s = await p.engine.create(c.var.actor.id, payload, {
            refuseExisting: c.req.query("refuseExisting") === "true",
          });
          return c.json({ checkIn: toCheckIn(s) }, 201);
        }),
    )
    .patch("/check-ins/:checkInId", route("updateCheckIn"), (c) =>
      run(c, async (p) => {
        const body = await O.readJsonObject(c);
        const payload: Record<string, unknown> = {};
        for (const k of ["focus", "intervalMinutes", "enabled"])
          if (body?.[k] !== undefined) payload[k] = body[k];
        return c.json(
          {
            checkIn: toCheckIn(
              await p.store.update(
                c.var.actor.id,
                c.req.param("checkInId"),
                payload,
              ),
            ),
          },
          200,
        );
      }),
    )
    .delete("/check-ins/:checkInId", route("deleteCheckIn", 204), (c) =>
      run(c, async (p) => {
        await p.store.remove(c.var.actor.id, c.req.param("checkInId"));
        return c.body(null, 204);
      }),
    )
    .post("/check-ins/:checkInId/run", route("runCheckIn"), (c) =>
      run(c, async (p) =>
        c.json(
          await p.engine.runNow(c.var.actor.id, c.req.param("checkInId")),
          200,
        ),
      ),
    )
    .get("/check-in-items", route("listCheckInItems"), (c) =>
      !proactive
        ? O.page(c, "checkInItems", [] as ReturnType<typeof toItem>[])
        : run(c, async (p) =>
            O.page(
              c,
              "checkInItems",
              (await p.store.suggestions(c.var.actor.id)).map(toItem),
            ),
          ),
    )
    .post(
      "/check-in-items/:checkInItemId/start",
      route("startCheckInItem"),
      (c) =>
        run(c, async (p) => {
          const { suggestion, task } = await p.engine.start(
            c.var.actor.id,
            c.req.param("checkInItemId"),
          );
          return c.json(
            {
              checkInItem: toItem(suggestion),
              task: {
                id: String(task.id ?? ""),
                conversationId: String(task.channelId ?? ""),
              },
            },
            200,
          );
        }),
    )
    .post(
      "/check-in-items/:checkInItemId/dismiss",
      route("dismissCheckInItem"),
      (c) =>
        run(c, async (p) =>
          c.json(
            {
              checkInItem: toItem(
                await p.engine.dismiss(
                  c.var.actor.id,
                  c.req.param("checkInItemId"),
                ),
              ),
            },
            200,
          ),
        ),
    )
    .get(
      "/check-in-usage",
      route("getCheckInUsage", {
        querySchema: z.object({ days: z.string().optional() }),
      }),
      O.adminOnly("Only an admin can read how check-ins are used."),
      async (c) => {
        const res = await readEnterpriseProactiveUsage(
          c.req.query("days") ?? null,
        );
        if (!res.ok)
          return O.problem(c, res.status, res.detail, { code: res.code });
        const raw = res.data as {
          bots?: Array<Record<string, unknown>>;
        } & Record<string, unknown>;
        return c.json(
          {
            ...raw,
            bots: (raw.bots ?? []).map(({ agentId, ...bot }) => ({
              botId: agentId,
              ...bot,
            })),
          },
          200,
        );
      },
    );
}

export type CheckInsRoutes = ReturnType<typeof createCheckInsRoutes>;
