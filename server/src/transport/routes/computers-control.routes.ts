import { z } from "zod";
import type { AuditStore } from "../../audit";
import type { BotBrowserRouteDeps } from "../../browser/bot-browser-state";
import { createDirectBotBrowserService } from "../../browser/direct-service";
import { seatOf } from "../../computer/route-context";
import { computerControlOps } from "../../computer/routes-control";
import { orgFactory, tagOp } from "../org";
import {
  type ComputerBaseDeps,
  createComputerGuard,
} from "./computers-fleet.routes";

const route = tagOp("Computers");

export interface ComputersControlRouteDeps extends ComputerBaseDeps {
  auditStore?: AuditStore;
  coworker?: {
    botBrowser?: Omit<
      BotBrowserRouteDeps,
      "gateway" | "auditStore" | "botName"
    >;
  };
}

/** Org-scoped Computer Human-in-the-Loop Control Handoff routes (6 chained routes). */
export function createComputersControlRoutes(deps: ComputersControlRouteDeps) {
  const { gateway, noComputer, compErr, guardBot, runAct } =
    createComputerGuard(deps);
  const botBrowser =
    gateway && deps.coworker?.botBrowser
      ? createDirectBotBrowserService({
          ...deps.coworker.botBrowser,
          gateway,
          auditStore: deps.auditStore,
        })
      : null;
  const ops = gateway ? computerControlOps(gateway, botBrowser) : null;

  return orgFactory
    .createApp()
    .get(
      "/computers/:botId/control",
      route("getComputerControl", {
        querySchema: z.object({ requestId: z.string().optional() }),
      }),
      async (c) => {
        if (!gateway) return noComputer(c);
        const denied = await guardBot(c, true);
        if (denied) return denied;
        try {
          return c.json(
            await gateway.control(
              await seatOf(gateway, c),
              c.req.query("requestId"),
            ),
            200,
          );
        } catch (error) {
          return compErr(c, error);
        }
      },
    )
    .post(
      "/computers/:botId/control/request",
      route("requestComputerControl"),
      (c) => (ops ? runAct(c, ops.requestHelp) : noComputer(c)),
    )
    .post(
      "/computers/:botId/control/take",
      route("takeComputerControl"),
      (c) => (ops ? runAct(c, ops.take) : noComputer(c)),
    )
    .post(
      "/computers/:botId/control/release",
      route("releaseComputerControl"),
      (c) => (ops ? runAct(c, ops.release) : noComputer(c)),
    )
    .post(
      "/computers/:botId/control/cancel",
      route("cancelComputerControl"),
      (c) => (ops ? runAct(c, ops.cancel) : noComputer(c)),
    )
    .post(
      "/computers/:botId/control/secret",
      route("requestComputerSecret"),
      (c) => (ops ? runAct(c, ops.requestSecret) : noComputer(c)),
    );
}

export type ComputersControlRoutes = ReturnType<
  typeof createComputersControlRoutes
>;
