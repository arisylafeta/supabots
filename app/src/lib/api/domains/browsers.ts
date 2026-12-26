import * as H from "../hc-client";
import type * as M from "../models";

export const changeBotBrowserTabs = H.p1<M.BrowserTabsRequest, M.BotBrowser>(
  "/computers",
  "/browser/tabs",
);
export const changePersonBrowserTabs = H.p1<
  M.BrowserTabsRequest,
  M.PersonBrowser
>("/people", "/browser/tabs");
export const clearBotBrowser = H.x1<M.BotBrowser>(
  "/computers",
  "/browser/clear",
);
export const clearPersonBrowser = H.x1<M.PersonBrowser>(
  "/people",
  "/browser/clear",
);
export const getBotBrowser = H.g1<M.BotBrowser>("/computers", "/browser");
export const getPersonBrowser = H.g1<M.PersonBrowser>("/people", "/browser");
export const narrateInBotBrowser = H.p1<
  M.BrowserNarrationRequest,
  { readonly ok: true }
>("/computers", "/browser/narration");
export const narrateInPersonBrowser = H.p1<
  M.BrowserNarrationRequest,
  { readonly ok: true }
>("/people", "/browser/narration");
export const navigateBotBrowser = H.p1<M.BrowserNavigateRequest, M.BotBrowser>(
  "/computers",
  "/browser/navigate",
);
export const navigatePersonBrowser = H.p1<
  M.BrowserNavigateRequest,
  M.PersonBrowser
>("/people", "/browser/navigate");
export const openPersonBrowser = H.x1<
  M.PersonBrowserWindowOpened | M.PersonRealBrowserOpened
>("/people", "/browser/open");
export const recordInBotBrowser = H.p1<M.BrowserRecordingRequest, M.BotBrowser>(
  "/computers",
  "/browser/recording",
);
export const recordInPersonBrowser = H.p1<
  M.BrowserRecordingRequest,
  M.PersonBrowser
>("/people", "/browser/recording");
