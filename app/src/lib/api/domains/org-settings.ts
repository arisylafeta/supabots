import * as H from "../hc-client";
import type * as M from "../models";

export const checkSetup = H.h0<M.SetupChecklist>(
  "POST",
  "/setup-checklist/check",
);
export const getDeployment = H.g0<M.Deployment>("/deployment");
export const getModelUsage = H.q0<M.ModelUsage, { days?: number }>(
  "/model-usage",
);
export const getOrganizationSettings =
  H.g0<M.OrganizationSettings>("/settings");
export const getSetupChecklist = H.g0<M.SetupChecklist>("/setup-checklist");
export const listComputerActions = H.q0<
  H.Pg<"computerActions", M.ComputerAction>,
  H.Cp
>("/computer-actions");
export const stopInactiveComputers = H.h0<{
  stopped: string[];
  skipped: string | null;
}>("POST", "/settings/stop-inactive-computers");
export const updateOrganizationSettings = H.b0<
  M.OrganizationSettingValues,
  M.OrganizationSettings
>("PATCH", "/settings");
