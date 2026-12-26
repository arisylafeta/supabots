import { computerWorkspaceOps } from "../../computer/routes-workspace";
import { orgFactory, tagOp } from "../org";
import {
  type ComputerBaseDeps,
  createComputerGuard,
} from "./computers-fleet.routes";

const route = tagOp("Computers");

/** Org-scoped Computer Shell Exec & Workspace Files routes (4 chained routes). */
export function createComputersWorkspaceRoutes(deps: ComputerBaseDeps) {
  const { gateway, noComputer, runAct } = createComputerGuard(deps);
  const ops = gateway ? computerWorkspaceOps(gateway) : null;

  return orgFactory
    .createApp()
    .post("/computers/:botId/exec", route("runComputerCommand"), (c) =>
      ops ? runAct(c, ops.exec) : noComputer(c),
    )
    .post("/computers/:botId/files/list", route("listComputerFiles"), (c) =>
      ops ? runAct(c, ops.listFiles) : noComputer(c),
    )
    .post("/computers/:botId/files/read", route("readComputerFile"), (c) =>
      ops ? runAct(c, ops.readFile) : noComputer(c),
    )
    .post("/computers/:botId/files/write", route("writeComputerFile"), (c) =>
      ops ? runAct(c, ops.writeFile) : noComputer(c),
    );
}

export type ComputersWorkspaceRoutes = ReturnType<
  typeof createComputersWorkspaceRoutes
>;
