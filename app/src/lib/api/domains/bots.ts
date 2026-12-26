import type { BotsRoutes } from "@server-routes/bots.routes";
import * as H from "../hc-client";
import type * as M from "../models";

const B = H.hcFactory((b, i) => H.hc<BotsRoutes>(b, i));

export const listBots = B.q0((c, query) => c.bots.$get({ query }));
export const getBot = B.g1((c, botId) =>
  c.bots[":botId"].$get({ param: { botId } }),
);
export const createBot = B.b0((c, json: M.CreateBotRequest, o) =>
  c.bots.$post({ json }, o),
);
export const updateBot = B.b1((c, botId, json: M.UpdateBotRequest, o) =>
  c.bots[":botId"].$patch({ param: { botId }, json }, o),
);
export const updateBotAvatar = B.b1(
  (c, botId, json: M.UpdateBotAvatarRequest, o) =>
    c.bots[":botId"].avatar.$patch({ param: { botId }, json }, o),
);
export const deleteBot = B.a1((c, botId, o) =>
  c.bots[":botId"].$delete({ param: { botId } }, o),
);
export const duplicateBot = B.a1((c, botId, o) =>
  c.bots[":botId"].duplicate.$post({ param: { botId } }, o),
);
export const hideBot = B.a1((c, botId, o) =>
  c.bots[":botId"].hide.$post({ param: { botId } }, o),
);
export const unhideBot = B.a1((c, botId, o) =>
  c.bots[":botId"].unhide.$post({ param: { botId } }, o),
);
export const pinBot = B.a1((c, botId, o) =>
  c.bots[":botId"].pin.$post({ param: { botId } }, o),
);
export const unpinBot = B.a1((c, botId, o) =>
  c.bots[":botId"].unpin.$post({ param: { botId } }, o),
);

export const getBotActivity = H.g1<M.BotActivity>("/bots", "/activity");
export const getBotHandoff = H.g1<M.BotHandoff>("/bots", "/handoff");
export const getBotLifecycle = H.g1<M.BotLifecycle>("/bots", "/lifecycle");
export const listBotAttention = H.q1<M.BotAttentionPage>(
  "/people",
  "/bot-attention",
);
export const pauseBot = H.x1<{
  lifecycle: M.BotLifecycle;
  stoppedTurns: number;
}>("/bots", "/pause");
export const resetBot = H.p1<
  H.Wr<"validateOnly", boolean>,
  { validateOnly: boolean; deleted: M.BotResetCounts }
>("/bots", "/reset");
export const resumeBot = H.x1<M.BotLifecycle>("/bots", "/resume");
export const stopBotHandoff = H.p1<H.Wr<"handoffId", string>>(
  "/bots",
  "/stop-handoff",
);
