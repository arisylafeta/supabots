import type {
  BrowserApiState,
  BrowserNarrationRequest,
  BrowserNavigateRequest,
  BrowserOpenResponse,
  BrowserTabsRequest,
  RealBrowser,
  RealBrowserOpenResponse,
} from "@openbot/shared/openbot-browser";
import type { QueryClient } from "@tanstack/react-query";
import {
  changePersonBrowserTabs,
  clearPersonBrowser,
  narrateInPersonBrowser,
  navigatePersonBrowser,
  openPersonBrowser,
  recordInPersonBrowser,
} from "@/lib/api/domains/browsers";
import { invMut, once } from "@/lib/api/every-page";
import { type ApiRequestOptions, organizationId } from "@/lib/api/request";
import { ClientError } from "@/lib/client";
import { computerKeys } from "@/lib/computers/queries";
import { browserKeys } from "./queries";

const brMut = <V = void, R = unknown>(
  qc: QueryClient,
  fn: (v: V) => Promise<R>,
  mode: "success" | "settled" = "success",
) => invMut(qc, [browserKeys.all], fn, mode);

/**
 * Opens the person's browser, or brings it forward when it is already open: a window on their desktop where a
 * host-side computer runs people's browsers, and elsewhere (hosted OpenBot, OpenBot Desktop) a browser the page shows. The answer says which, and names the computer the live screen
 * streams.
 *
 * With a host-side computer it may instead be the person's own everyday Chrome or Edge (`opened`): brought forward when the
 * Recorder in it is connected, or showing the Recorder's store page for them to add it.
 */
export const openBrowserMutationOptions = (qc: QueryClient) =>
  brMut(qc, openBrowser);

function openBrowser(): Promise<BrowserOpenResponse | RealBrowserOpenResponse> {
  return openPersonBrowser(organizationId(), "me", once(), {
    fallback: "Couldn't open your browser. Try again.",
  });
}

export type BrowserRecordingStart = {
  title: string;
  language?: string;
  /** Whether the person narrates this recording, as they chose: the Recorder opens a microphone only when true. */
  narrate?: boolean;
};

const startBrowserRecording = (
  v: BrowserRecordingStart,
): Promise<BrowserApiState> =>
  recordInPersonBrowser(
    organizationId(),
    "me",
    {
      action: "start",
      title: v.title,
      ...(v.language ? { language: v.language } : {}),
      ...(v.narrate !== undefined ? { narrate: v.narrate } : {}),
    },
    once(),
    { fallback: "Couldn't start recording. Try again." },
  );

/** Starts recording the tab the person is on, named for the task. `language` is the one narration is heard in. */
export const startBrowserRecordingMutationOptions = (qc: QueryClient) =>
  brMut(qc, startBrowserRecording);

const REAL_BROWSER_NAMES: Record<RealBrowser, string> = {
  chrome: "Google Chrome",
  msedge: "Microsoft Edge",
};

/**
 * What the person is told when Open put the Recorder's page in the store of their own browser, rather than opening a
 * browser with the Recorder in it: the page is there, in the browser named, and adding it is what lets them record in
 * that browser.
 */
export function storeOpenedSentence(browser: RealBrowser): string {
  return `The Supabots Recorder's page is open in ${REAL_BROWSER_NAMES[browser]}. Add it there to record in your own browser.`;
}

/** What the person is told when Start recording found their own everyday browser rather than the one OpenBot opens:
 * OpenBot cannot start the Recorder there, so they start it with its own button. */
export const RECORD_THERE =
  "Your browser is open. Start recording with the Recorder's button in its toolbar.";

/**
 * Start recording where the browser is a window on the person's desktop: opens it, or brings it forward,
 * and starts recording in it, so the person is doing the task as soon as the window is in front of them. Open answers
 * once the Recorder in it is connected, so the start that follows finds it ready.
 *
 * Where Open brought forward the person's own everyday Chrome or Edge instead (`opened`), OpenBot cannot start the
 * Recorder in it: the person is told to press its button there.
 */
export const openAndStartBrowserRecordingMutationOptions = (qc: QueryClient) =>
  brMut(
    qc,
    async (variables: BrowserRecordingStart): Promise<BrowserApiState> => {
      const opened = await openBrowser();
      if ("opened" in opened)
        throw new Error(
          opened.opened === "store"
            ? storeOpenedSentence(opened.browser)
            : RECORD_THERE,
        );
      return startBrowserRecording(variables);
    },
    "settled",
  );

export const stopBrowserRecordingMutationOptions = (qc: QueryClient) =>
  brMut(
    qc,
    (): Promise<BrowserApiState> =>
      recordInPersonBrowser(
        organizationId(),
        "me",
        { action: "stop" },
        once(),
        {
          fallback: "Couldn't stop recording. Try again.",
        },
      ),
  );

/** A new tab, or switching to or closing one, in the browser the page shows. */
export const browserTabsMutationOptions = (qc: QueryClient) =>
  brMut(
    qc,
    (request: BrowserTabsRequest): Promise<BrowserApiState> =>
      changePersonBrowserTabs(organizationId(), "me", request, once(), {
        fallback: "Couldn't change the tabs. Try again.",
      }),
  );

/** An address typed into the address bar, or back, forward or reload, in the tab the person is on. */
export const navigateBrowserMutationOptions = (qc: QueryClient) =>
  brMut(
    qc,
    (request: BrowserNavigateRequest): Promise<BrowserApiState> =>
      navigatePersonBrowser(organizationId(), "me", request, once(), {
        fallback: "Couldn't open that page. Try again.",
      }),
  );

/**
 * Wipes the person's browser: cookies, saved passwords, history and site storage, which signs it out of everything. One
 * that was open opens again, fresh; the answer is the browser after it.
 */
export const clearBrowserMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    // Settings > Computer lists the browser too, with whether it runs.
    [browserKeys.all, computerKeys.fleet()],
    (): Promise<BrowserApiState> =>
      clearPersonBrowser(organizationId(), "me", once(), {
        fallback: "Couldn't clear your browser. Try again.",
      }),
    "settled",
  );

type Unsent<T> = T extends unknown ? Omit<T, "sentAt"> : never;
/** A narration post as the page makes it: `sentAt` is stamped as it leaves (`sendNarration`). */
export type NarrationPost = Unsent<BrowserNarrationRequest>;

/**
 * One thing the person's narration says to the Recorder in their browser: a phrase they said, with when they started
 * and stopped saying it, or that they began a phrase or stopped speaking.
 *
 * `sentAt` is this computer's clock as the post leaves, stamped here rather than by the caller: the server shifts every
 * time in it by its own clock on arrival minus `sentAt`, so a post that waited its turn must not carry the time it
 * was queued.
 *
 * A plain function rather than a mutation: nothing cached changes, and it is a step inside a recording rather than a
 * write somebody pressed a button for. It answers whether the post was taken, and when it was not, the server's own
 * sentence if it said one, instead of throwing, because that is told to the person beside the narration switch and the
 * recording carries on.
 */
export function sendNarration(post: NarrationPost): Promise<NarrationAnswer> {
  return sendNarrationWith(
    (narration, options) =>
      narrateInPersonBrowser(
        organizationId(),
        "me",
        narration,
        once(),
        options,
      ),
    post,
  );
}

/** Whether a narration post was taken, and when it was not, the server's own sentence for why if it said one. */
export type NarrationAnswer =
  | { ok: true }
  | { ok: false; error: string | null };

/**
 * `sendNarration` through `send`, the narration operation of the person's own browser or of a Bot's browser
 * (`lib/bot-browser`), which take the same body and answer the same way.
 *
 * The fallback is empty on purpose: a refusal then carries the server's own sentence or nothing, and only the
 * server's is told to the person.
 */
export async function sendNarrationWith(
  send: (
    narration: BrowserNarrationRequest,
    options: ApiRequestOptions,
  ) => Promise<unknown>,
  post: NarrationPost,
): Promise<NarrationAnswer> {
  try {
    await send({ ...post, sentAt: Date.now() } as BrowserNarrationRequest, {
      fallback: "",
    });
    return { ok: true };
  } catch (error) {
    const said = error instanceof ClientError ? error.message.trim() : "";
    return { ok: false, error: said || null };
  }
}
