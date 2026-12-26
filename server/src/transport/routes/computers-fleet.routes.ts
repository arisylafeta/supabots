import { isPersonBrowserId } from "@openbot/shared/openbot-browser";
import { computerAccessCheck } from "../../agents/computer-access";
import type { AgentProfileStore } from "../../agents/profile-store";
import { ownsPersonBrowser } from "../../browser/person";
import { personSeat, seatText } from "../../computer/computer-key";
import type { ComputerGateway } from "../../computer/gateway";
import type { PageFrameStore } from "../../computer/page-frames";
import {
  act,
  actionFailure,
  actorOf,
  errorBody,
  seatOf,
  statusFor,
} from "../../computer/route-context";
import { runFleetTargetAction } from "../../computer/routes-admin";
import * as O from "../org";

const route = O.tagOp("Computers");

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
    if (isPersonBrowserId(botId)) {
      return allowPersonBrowser && ownsPersonBrowser(c.var.actor, botId)
        ? null
        : O.problem(c, 404, "There is no such Bot.");
    }
    return (await canUseBot(c.var.actor, botId))
      ? null
      : O.problem(c, 404, "There is no such Bot.");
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

export interface ComputersFleetRouteDeps extends ComputerBaseDeps {
  pageFrames?: PageFrameStore;
}

/** Org-scoped Computer Fleet, Status, Screenshot & Page Read routes (9 chained routes). */
export function createComputersFleetRoutes(deps: ComputersFleetRouteDeps) {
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
      route("listComputers"),
      O.adminOnly("Only an admin can see the computers."),
      async (c) => {
        if (!gateway) {
          return c.json(
            { computers: [], isolation: "per-person", nextCursor: null },
            200,
          );
        }
        try {
          const data = await gateway.computers();
          return c.json(
            {
              computers: data.computers ?? [],
              isolation: data.isolation ?? "per-person",
              nextCursor: null,
            },
            200,
          );
        } catch (error) {
          return compErr(c, error);
        }
      },
    )
    .post("/computers/stop", route("stopComputer"), manageAdmin, (c) =>
      runFleetAction(c, "stop"),
    )
    .post("/computers/reset", route("resetComputer"), manageAdmin, (c) =>
      runFleetAction(c, "reset"),
    )
    .post("/computers/update", route("updateComputer"), manageAdmin, (c) =>
      runFleetAction(c, "update"),
    )
    .get("/computers/:botId", route("getComputer"), readStatus)
    .post("/computers/:botId/wake", route("wakeComputer"), readStatus)
    .get("/computers/:botId/screenshot", route("getComputerScreenshot"), (c) =>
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
      route("getComputerPageFrame"),
      async (c) => {
        if (!gateway || !pageFrames) return c.json({ frame: null }, 200);
        const denied = await guardBot(c);
        if (denied) return denied;
        const botId = c.req.param("botId");
        const toolCallId = c.req.param("toolCallId");
        if (
          !botId.trim() ||
          !toolCallId.trim() ||
          botId.length > 200 ||
          toolCallId.length > 200
        )
          return O.problem(c, 400, "A Bot and a turn are required.");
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
    .get("/computers/:botId/page", route("readComputerPage"), (c) =>
      withBotSeat(c, false, async (gw, seat) =>
        c.json(await gw.read(seat), 200),
      ),
    );
}

export type ComputersFleetRoutes = ReturnType<
  typeof createComputersFleetRoutes
>;
