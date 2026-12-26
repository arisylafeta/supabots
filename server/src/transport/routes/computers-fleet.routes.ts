import { isPersonBrowserId } from "@openbot/shared/openbot-browser";
import { z } from "zod";
import { computerAccessCheck } from "../../agents/computer-access";
import type { AgentProfileStore } from "../../agents/profile-store";
import { ownsPersonBrowser } from "../../browser/person";
import { personSeat, seatText } from "../../computer/computer-key";
import type { ComputerGateway } from "../../computer/gateway";
import {
  act,
  actionFailure,
  actorOf,
  errorBody,
  seatOf,
  statusFor,
} from "../../computer/route-context";
import { runFleetTargetAction } from "../../computer/routes-admin";
import type { TransportDeps } from "../deps";
import * as O from "../org";
import * as S from "../schemas";

const route = O.tagOp("Computers");
const fleetTargetReq = z.object({ computer: S.so, all: S.bo });
const computerStatusRes = z.object({ botId: S.s, state: S.s, reason: S.so });
const frameRes = z.object({ frame: S.rec.nullable() });

export interface ComputerBaseDeps {
  computerGateway?: ComputerGateway;
  agentProfileStore?: AgentProfileStore;
}

export function createComputerGuard(deps: ComputerBaseDeps) {
  const gateway = deps.computerGateway;
  const canUseBot = deps.agentProfileStore
    ? computerAccessCheck(deps.agentProfileStore)
    : async () => true;
  const noComputer = (c: O.OrgContext) =>
    O.unavail(
      c,
      "This Supabots has no computer set up for its Bots.",
      "computer_not_configured",
    );
  const compErr = (c: O.OrgContext, error: unknown) =>
    O.problem(
      c,
      statusFor(error),
      String(errorBody(error).error ?? "Computer unavailable."),
    );

  async function guardBot(c: O.OrgContext, allowPersonBrowser = false) {
    const botId = c.req.param("botId") ?? "";
    const ok = isPersonBrowserId(botId)
      ? allowPersonBrowser && ownsPersonBrowser(c.var.actor, botId)
      : await canUseBot(c.var.actor, botId);
    return ok ? null : O.notFound(c, "There is no such Bot.");
  }

  async function runAct(c: O.OrgContext, fn: Parameters<typeof act>[2]) {
    if (!gateway) return noComputer(c);
    const denied = await guardBot(c);
    if (denied) return denied;
    const res = await act(c, gateway.seatFor, fn);
    return res.status >= 400 ? O.toProblemResponse(c, res) : res;
  }

  return { gateway, noComputer, compErr, guardBot, runAct };
}

/** Org-scoped Computer Fleet, Status, Screenshot & Page Read routes (9 chained routes). */
export function createComputersFleetRoutes(deps: TransportDeps) {
  const { pageFrames } = deps;
  const { gateway, noComputer, compErr, guardBot } = createComputerGuard(deps);

  async function runFleetAction(
    c: O.OrgContext,
    action: "stop" | "reset" | "update",
  ) {
    if (!gateway) return noComputer(c);
    try {
      const res = await runFleetTargetAction(
        gateway,
        actorOf(c.var.actor),
        action,
        await O.readJsonObject(c),
      );
      return res.ok
        ? c.json(res.data, 200)
        : O.problem(c, res.status, res.error);
    } catch (error) {
      return O.toProblemResponse(c, actionFailure(c, error));
    }
  }

  async function withBotSeat<R>(
    c: O.OrgContext,
    allowPersonBrowser: boolean,
    fn: (
      gw: ComputerGateway,
      seat: Awaited<ReturnType<typeof seatOf>>,
    ) => Promise<R>,
  ) {
    if (!gateway) return noComputer(c);
    const denied = await guardBot(c, allowPersonBrowser);
    if (denied) return denied;
    try {
      return await fn(gateway, await seatOf(gateway, c));
    } catch (error) {
      return compErr(c, error);
    }
  }

  const readStatus = (c: O.OrgContext) =>
    withBotSeat(c, true, async (gw, seat) =>
      c.json(
        { ...(await gw.status(seat)), botId: c.req.param("botId") ?? "" },
        200,
      ),
    );
  const manageAdmin = O.adminOnly("Only an admin can manage computers.");

  return O.orgFactory
    .createApp()
    .get(
      "/computers",
      route.list("listComputers", S.computersPageSchema),
      O.adminOnly("Only an admin can see the computers."),
      async (c) => {
        try {
          const data = gateway ? await gateway.computers() : null;
          return c.json(
            {
              computers: data?.computers ?? [],
              isolation: data?.isolation ?? "per-person",
              nextCursor: null as string | null,
            },
            200,
          );
        } catch (error) {
          return compErr(c, error);
        }
      },
    )
    .post(
      "/computers/stop",
      route("stopComputer", fleetTargetReq, S.rec),
      manageAdmin,
      (c) => runFleetAction(c, "stop"),
    )
    .post(
      "/computers/reset",
      route("resetComputer", fleetTargetReq, S.rec),
      manageAdmin,
      (c) => runFleetAction(c, "reset"),
    )
    .post(
      "/computers/update",
      route("updateComputer", fleetTargetReq, S.rec),
      manageAdmin,
      (c) => runFleetAction(c, "update"),
    )
    .get(
      "/computers/:botId",
      route("getComputer", computerStatusRes),
      readStatus,
    )
    .post(
      "/computers/:botId/wake",
      route("wakeComputer", computerStatusRes),
      readStatus,
    )
    .get(
      "/computers/:botId/screenshot",
      route("getComputerScreenshot", S.rec),
      (c) =>
        withBotSeat(c, true, async (gw, seat) => {
          const status = await gw.status(seat);
          return status.state === "ready"
            ? c.json(await gw.screenshot(seat), 200)
            : c.json(
                {
                  ready: false,
                  state: status.state,
                  ...(status.reason ? { reason: status.reason } : {}),
                },
                200,
              );
        }),
    )
    .get(
      "/computers/:botId/page-frames/:toolCallId",
      route("getComputerPageFrame", frameRes),
      async (c) => {
        if (!gateway || !pageFrames) return c.json({ frame: null }, 200);
        const denied = await guardBot(c);
        if (denied) return denied;
        const [botId, toolCallId] = [
          c.req.param("botId"),
          c.req.param("toolCallId"),
        ];
        if (
          !botId.trim() ||
          !toolCallId.trim() ||
          botId.length > 200 ||
          toolCallId.length > 200
        )
          return O.badRequest(c, "A Bot and a turn are required.");
        const seat = await seatOf(gateway, c);
        for (const id of new Set([
          seatText(seat),
          seatText(personSeat(c.var.actor.id, botId)),
          botId,
        ])) {
          const stored = await pageFrames.load(id, toolCallId);
          if (stored) return c.json({ frame: stored }, 200);
        }
        return c.json({ frame: null }, 200);
      },
    )
    .get("/computers/:botId/page", route("readComputerPage", S.rec), (c) =>
      withBotSeat(c, false, async (gw, seat) =>
        c.json(await gw.read(seat), 200),
      ),
    );
}

export type ComputersFleetRoutes = ReturnType<
  typeof createComputersFleetRoutes
>;
