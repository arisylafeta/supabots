import * as H from "../hc-client";
import type * as M from "../models";

export const createApp = H.p0<M.AddAppFromDirectory | M.AddAppByAddress, M.App>(
  "/apps",
);
export const deleteApp = H.d1("/apps");
export const getAppSetup = H.g0<M.AppSetup>("/app-setup");
export const getShortenedToolNames = H.g0<M.ShortenedToolNames>(
  "/shortened-tool-names",
);
export const listAppDirectory = H.q0<
  H.Pg<"entries", M.AppDirectoryEntry>,
  {
    search?: string;
    source?: "catalogue" | "directory";
    limit?: number;
    cursor?: string;
  }
>("/app-directory");
export const listApps = H.q0<H.Pg<"apps", M.App>, H.Cp>("/apps");
export const refreshApp = H.x1<M.App>("/apps", "/refresh");
export const setAppAccountMode = H.u1<
  {
    mode: "personal" | "shared";
    approvals?: M.AppAccountModeRequestApprovals;
    validateOnly?: boolean;
  },
  M.AppAccountModeChange
>("/apps", "/account-mode");
export const setAppOAuthClient = H.u1<{
  clientId: string;
  clientSecret: string;
}>("/apps", "/oauth-client");
export const updateApp = H.k1<
  { ownerGrants?: ("any" | "admin") | null },
  M.App
>("/apps");
