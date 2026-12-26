import * as H from "../hc-client";
import type * as M from "../models";

const B = "/bots";
const R = "/app-access-requests";
const S = "/shared-use-requests";

export const approveAppAccessRequest = H.o1<
  { actions?: string[] },
  M.AppAccessApproval
>("POST", R, "/approve");
export const approveBotApp = H.x2<M.AppAccessApproval>(B, "/apps", "/approve");
export const approveSharedUseRequest = H.x1<M.SharedUseRequest>(S, "/approve");
export const batchUpdateBotGrants = H.p1<
  {
    appId: string;
    add: string[];
    remove: string[];
    authoring?: M.BotGrantChangesAuthoring;
    approval?: M.SharedAccountApproval;
  },
  { added: string[]; removed: string[] }
>(B, "/grants/batch-update");
export const createAppAccessRequest = H.p0<
  { botId: string; appId: string },
  M.AppAccessRequest
>(R);
export const createSharedUseRequest = H.p0<
  { botId: string; serverId: string; reason: "publish" | "trigger" },
  { id: string; created: boolean }
>(S);
export const declineSharedUseRequest = H.x1<M.SharedUseRequest>(S, "/decline");
export const deleteAppAccessRequest = H.d1(R);
export const deleteBotGrant = H.d2(B, "/grants");
export const dismissAppAccessRequest = H.x1<M.AppAccessRequest>(R, "/dismiss");
export const getAppTeamGrants = H.g1<M.AppTeamGrants>("/apps", "/team-grants");
export const getBotApp = H.g2<M.BotApp>(B, "/apps");
export const getBotSharedUse = H.g1<{
  apps: M.BotSharedApp[];
  pending: M.SharedUseRequest[];
}>(B, "/shared-use");
export const giveBotApp = H.x2<{ given: string[] }>(B, "/apps", "/give");
export const listAppAccessRequests = H.q0<
  H.Pg<"appAccessRequests", M.AppAccessRequest>,
  H.Cp & { appId?: string }
>(R);
export const listBotApps = H.q1<H.Pg<"apps", M.BotApp>>(B, "/apps");
export const listBotGrants = H.q1<
  H.Pg<"grants", M.BotGrant>,
  H.Cp & { kind?: "action" | "skill" | "bot" }
>(B, "/grants");
export const listGiveableApps = H.q1<H.Pg<"apps", M.GiveableApp>>(
  "/people",
  "/giveable-apps",
);
export const listSharedUseRequests =
  H.q0<H.Pg<"sharedUseRequests", M.SharedUseRequest>>(S);
export const replaceAppTeamGrants = H.u1<M.AppTeamGrantsInput, M.AppTeamGrants>(
  "/apps",
  "/team-grants",
);
export const replaceBotGrant = H.o2<
  { approval?: M.SharedAccountApproval },
  M.BotGrant
>("PUT", B, "/grants");
export const replayBotGrants = H.p1<
  { appId: string; grants: string[] },
  {
    check: M.BotGrantCheck;
    warning: string | null;
    changes: M.BotGrantReplayChanges;
    report: M.BotGrantReplayReport | null;
  }
>(B, "/grants/replay");
export const takeBackBotApp = H.x2<{ takenBack: string[] }>(
  B,
  "/apps",
  "/take-back",
);
export const translateBotGrants = H.p1<
  { appId: string; text: string },
  M.BotGrantTranslation
>(B, "/grants/translate");
