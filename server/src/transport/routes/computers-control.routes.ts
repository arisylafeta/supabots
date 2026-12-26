import { z } from "zod";
import { createDirectBotBrowserService } from "../../browser/direct-service";
import { seatOf } from "../../computer/route-context";
import { computerControlOps } from "../../computer/routes-control";
import { computerWorkspaceOps } from "../../computer/routes-workspace";
import type { TransportDeps } from "../deps";
import * as O from "../org";
import { createComputerGuard } from "./computers-fleet.routes";

const route = O.tagOp("Computers");

/** Org-scoped Computer Control Handoff, Shell Exec & Workspace Files routes (10 chained routes). */
export function createComputersControlRoutes(deps: TransportDeps) {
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
  const ctrl = gateway ? computerControlOps(gateway, botBrowser) : null;
  const ws = gateway ? computerWorkspaceOps(gateway) : null;
  const act = (fn?: Parameters<typeof runAct>[1]) => (c: O.OrgContext) =>
    fn ? runAct(c, fn) : noComputer(c);

  return O.orgFactory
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
      act(ctrl?.requestHelp),
    )
    .post(
      "/computers/:botId/control/take",
      route("takeComputerControl"),
      act(ctrl?.take),
    )
    .post(
      "/computers/:botId/control/release",
      route("releaseComputerControl"),
      act(ctrl?.release),
    )
    .post(
      "/computers/:botId/control/cancel",
      route("cancelComputerControl"),
      act(ctrl?.cancel),
    )
    .post(
      "/computers/:botId/control/secret",
      route("requestComputerSecret"),
      act(ctrl?.requestSecret),
    )
    .post("/computers/:botId/exec", route("runComputerCommand"), act(ws?.exec))
    .post(
      "/computers/:botId/files/list",
      route("listComputerFiles"),
      act(ws?.listFiles),
    )
    .post(
      "/computers/:botId/files/read",
      route("readComputerFile"),
      act(ws?.readFile),
    )
    .post(
      "/computers/:botId/files/write",
      route("writeComputerFile"),
      act(ws?.writeFile),
    );
}

export type ComputersControlRoutes = ReturnType<
  typeof createComputersControlRoutes
>;
