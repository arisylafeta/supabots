import type { DeploymentRoutes } from "@server-routes/deployment.routes";
import type { OrgSettingsRoutes } from "@server-routes/org-settings.routes";
import * as H from "../hc-client";
import type * as M from "../models";

const D = H.hcFactory((b, i) => H.hc<DeploymentRoutes>(b, i));
const S = H.hcFactory((b, i) => H.hc<OrgSettingsRoutes>(b, i));

export const getDeployment = D.g0((c) => c.deployment.$get());
export const getOrganizationSettings = S.g0((c) => c.settings.$get());
export const updateOrganizationSettings = S.b0(
  (c, json: M.OrganizationSettingValues, o) => c.settings.$patch({ json }, o),
);
export const checkSetup = S.a0((c, o) =>
  c["setup-checklist"].check.$post({}, o),
);
export const getSetupChecklist = S.g0((c) => c["setup-checklist"].$get());
export const getModelUsage = S.asQ0<M.ModelUsage>((c, q) =>
  c["model-usage"].$get({ query: q }),
);
export const listComputerActions = S.asQ0<
  H.Pg<"computerActions", M.ComputerAction>
>((c, q) => c["computer-actions"].$get({ query: q }));
export const stopInactiveComputers = S.asA0<{
  stopped: string[];
  skipped: string | null;
}>((c, o) => c.settings["stop-inactive-computers"].$post({}, o));
