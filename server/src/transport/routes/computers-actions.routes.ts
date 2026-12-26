import {
  ActionRefusedError,
  NavigationRefusedError,
} from "../../computer/gateway";
import type { PageFrameStore } from "../../computer/page-frames";
import { actorOf, seatOf } from "../../computer/route-context";
import {
  computerActionOps,
  keepComputerFrame,
  validateHumanInput,
} from "../../computer/routes-actions";
import { computerControlOps } from "../../computer/routes-control";
import * as O from "../org";
import {
  type ComputerBaseDeps,
  createComputerGuard,
} from "./computers-fleet.routes";

const route = O.tagOp("Computers");

export interface ComputersActionsRouteDeps extends ComputerBaseDeps {
  pageFrames?: PageFrameStore;
}

/** Org-scoped Computer Human Input & Browser Interaction routes (8 chained routes). */
export function createComputersActionsRoutes(deps: ComputersActionsRouteDeps) {
  const { pageFrames } = deps;
  const { gateway, noComputer, compErr, guardBot, runAct } =
    createComputerGuard(deps);
  const ops = gateway ? computerActionOps(gateway) : null;
  const ctrl = gateway ? computerControlOps(gateway) : null;

  return O.orgFactory
    .createApp()
    .post(
      "/computers/:botId/human-input/secret",
      route("supplyComputerSecret"),
      (c) => (ctrl ? runAct(c, ctrl.supplySecret) : noComputer(c)),
    )
    .post(
      "/computers/:botId/human-input/:kind",
      route("sendComputerHumanInput"),
      async (c) => {
        if (!gateway) return noComputer(c);
        const denied = await guardBot(c);
        if (denied) return denied;
        const parsed = validateHumanInput(
          c.req.param("kind"),
          await O.readJsonObject(c),
        );
        if (!parsed.ok) return O.problem(c, 400, parsed.error);
        try {
          return c.json(
            await gateway.humanInput(await seatOf(gateway, c), parsed.input),
            200,
          );
        } catch (error) {
          return compErr(c, error);
        }
      },
    )
    .post(
      "/computers/:botId/snapshot",
      route("snapshotComputer"),
      async (c) => {
        if (!gateway) return noComputer(c);
        const denied = await guardBot(c);
        if (denied) return denied;
        try {
          return c.json(await gateway.snapshot(await seatOf(gateway, c)), 200);
        } catch (error) {
          return compErr(c, error);
        }
      },
    )
    .post(
      "/computers/:botId/navigate",
      route("navigateComputer"),
      async (c) => {
        if (!gateway) return noComputer(c);
        const denied = await guardBot(c);
        if (denied) return denied;
        const body = await O.readJsonObject(c);
        if (typeof body?.url !== "string" || !body.url.trim())
          return O.problem(c, 400, "A web address is required.");
        const toolCallId =
          typeof body.toolCallId === "string" ? body.toolCallId : "";
        try {
          const seat = await seatOf(gateway, c);
          const result = await gateway.navigate(
            seat,
            actorOf(c.var.actor),
            body.url.trim(),
            toolCallId || undefined,
          );
          await keepComputerFrame(
            gateway,
            pageFrames,
            seat,
            toolCallId,
            result.url,
            result.title,
          );
          return c.json(result, 200);
        } catch (error) {
          if (error instanceof ActionRefusedError)
            return O.problem(c, 403, error.message, {
              extra: { rule: error.rule },
            });
          if (error instanceof NavigationRefusedError)
            return O.problem(c, 403, error.message);
          return compErr(c, error);
        }
      },
    )
    .post("/computers/:botId/click", route("clickComputer"), (c) =>
      ops ? runAct(c, ops.click) : noComputer(c),
    )
    .post("/computers/:botId/type", route("typeComputer"), (c) =>
      ops ? runAct(c, ops.type) : noComputer(c),
    )
    .post("/computers/:botId/key", route("pressComputerKey"), (c) =>
      ops ? runAct(c, ops.key) : noComputer(c),
    )
    .post("/computers/:botId/scroll", route("scrollComputer"), (c) =>
      ops ? runAct(c, ops.scroll) : noComputer(c),
    );
}

export type ComputersActionsRoutes = ReturnType<
  typeof createComputersActionsRoutes
>;
