import type { BotBrowserApiState } from "@openbot/shared/bot-browser";
import type {
  BrowserNavigateRequest,
  BrowserTabsRequest,
} from "@openbot/shared/openbot-browser";
import type { QueryClient } from "@tanstack/react-query";
import {
  changeBotBrowserTabs,
  clearBotBrowser,
  narrateInBotBrowser,
  navigateBotBrowser,
  recordInBotBrowser,
} from "@/lib/api/domains/browsers";
import { invMut, once } from "@/lib/api/every-page";
import { organizationId } from "@/lib/api/request";
import {
  type NarrationAnswer,
  type NarrationPost,
  sendNarrationWith,
} from "@/lib/browser/mutations";
import { botBrowserKeys } from "./queries";

/*
 * WRITES TO A BOT'S BROWSER, by the person holding its wheel. The server refuses each of them (409, with its own
 * sentence) to anyone else, so these carry no rule of their own about who may: the app shows the server's sentence.
 *
 * Each factory is for one Bot, as the screen it is pressed in is: the request bodies are then exactly the person's own
 * browser's, which is what lets the Bot's screen share the bar and the Record controls with the Browser page.
 */
const mut = <V = void>(
  qc: QueryClient,
  botId: string,
  fn: (v: V) => Promise<BotBrowserApiState>,
  mode: "success" | "settled" = "success",
) => invMut(qc, [botBrowserKeys.state(botId)], fn, mode);

/**
 * Starts recording the tab the person is on in the Bot's browser, named for the task, for the person alone.
 *
 * Whether they narrate is not passed on: a Bot's browser is narrated from this page (`external`), whose microphone opens
 * only by the person's choice (`useNarration`), and the Recorder there has no microphone to open.
 */
export const startBotBrowserRecordingMutationOptions = (
  qc: QueryClient,
  botId: string,
) =>
  mut(qc, botId, (v: { title: string; language?: string }) =>
    recordInBotBrowser(
      organizationId(),
      botId,
      {
        action: "start",
        title: v.title,
        ...(v.language ? { language: v.language } : {}),
      },
      once(),
      { fallback: "Couldn't start recording. Try again." },
    ),
  );

/**
 * Stops the person's recording. Read again on a refusal as well as on success: the one refusal there is, a recording
 * that is not theirs or not running, means the computer ended it under them (the wheel went back), and the read is what
 * says so.
 */
export const stopBotBrowserRecordingMutationOptions = (
  qc: QueryClient,
  botId: string,
) =>
  mut(
    qc,
    botId,
    () =>
      recordInBotBrowser(organizationId(), botId, { action: "stop" }, once(), {
        fallback: "Couldn't stop recording. Try again.",
      }),
    "settled",
  );

/** A new tab, or switching to or closing one, in the Bot's browser. */
export const botBrowserTabsMutationOptions = (qc: QueryClient, botId: string) =>
  mut(qc, botId, (request: BrowserTabsRequest) =>
    changeBotBrowserTabs(organizationId(), botId, request, once(), {
      fallback: "Couldn't change the tabs. Try again.",
    }),
  );

/** An address typed into the bar, or back, forward or reload, in the tab the person is on in the Bot's browser. */
export const navigateBotBrowserMutationOptions = (
  qc: QueryClient,
  botId: string,
) =>
  mut(qc, botId, (request: BrowserNavigateRequest) =>
    navigateBotBrowser(organizationId(), botId, request, once(), {
      fallback: "Couldn't open that page. Try again.",
    }),
  );

/**
 * Wipes the Bot's browser for the person holding its wheel: cookies, saved passwords, history and site storage, which
 * signs it out of everything. The answer is the fresh browser, started again under them.
 */
export const clearBotBrowserMutationOptions = (
  qc: QueryClient,
  botId: string,
) =>
  mut(
    qc,
    botId,
    () =>
      clearBotBrowser(organizationId(), botId, once(), {
        fallback: "Couldn't clear the browser. Try again.",
      }),
    "settled",
  );

/**
 * One thing the person's narration says to the Recorder in the Bot's browser, exactly as `sendNarration` does for their
 * own: a plain function for the same reasons, answering rather than throwing.
 */
export const sendBotBrowserNarration = (
  botId: string,
  post: NarrationPost,
): Promise<NarrationAnswer> =>
  sendNarrationWith(
    (narration, options) =>
      narrateInBotBrowser(organizationId(), botId, narration, once(), options),
    post,
  );
