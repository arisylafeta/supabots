import * as H from "../hc-client";
import type * as M from "../models";

export const createBot = H.p0<M.CreateBotRequest, M.BotResponse>("/bots");
export const deleteBot = H.d1("/bots");
export const duplicateBot = H.x1<M.BotResponse>("/bots", "/duplicate");
export const getBot = H.g1<M.BotResponse>("/bots");
export const getBotActivity = H.g1<M.BotActivity>("/bots", "/activity");
export const getBotHandoff = H.g1<M.BotHandoff>("/bots", "/handoff");
export const getBotLifecycle = H.g1<M.BotLifecycle>("/bots", "/lifecycle");
export const hideBot = H.x1<M.BotResponse>("/bots", "/hide");
export const listBotAttention = H.q1<M.BotAttentionPage>(
  "/people",
  "/bot-attention",
);
export const listBots = H.q0<
  M.BotPage,
  { hidden?: boolean; scope?: M.ListBotsScope; limit?: number; cursor?: string }
>("/bots");
export const pauseBot = H.x1<{
  lifecycle: M.BotLifecycle;
  stoppedTurns: number;
}>("/bots", "/pause");
export const pinBot = H.x1<M.BotResponse>("/bots", "/pin");
export const resetBot = H.p1<
  H.Wr<"validateOnly", boolean>,
  { validateOnly: boolean; deleted: M.BotResetCounts }
>("/bots", "/reset");
export const resumeBot = H.x1<M.BotLifecycle>("/bots", "/resume");
export const stopBotHandoff = H.p1<H.Wr<"handoffId", string>>(
  "/bots",
  "/stop-handoff",
);
export const unhideBot = H.x1<M.BotResponse>("/bots", "/unhide");
export const unpinBot = H.x1<M.BotResponse>("/bots", "/unpin");
export const updateBot = H.k1<M.UpdateBotRequest, M.UpdateBotResponse>("/bots");
export const updateBotAvatar = H.k1<M.UpdateBotAvatarRequest, M.BotResponse>(
  "/bots",
  "/avatar",
);
