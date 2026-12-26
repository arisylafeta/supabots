import { botBrowserComputerPaths } from "@openbot/shared/bot-browser";
import {
  type BrowserOpenResponse,
  type BrowserState,
  browserComputerPaths,
  browserNavigateRequestSchema,
  browserRecordingRequestSchema,
  browserTabsRequestSchema,
} from "@openbot/shared/openbot-browser";
import { type AuditStore, recordAuditEvent } from "../audit/sink";
import type { AppVariables } from "../auth/guards";
import { reasonWithoutStatement } from "../db/query-failure";
import { recorderAudit } from "../recorder/connected";
import { createBotBrowserRecording } from "./bot-browser-recording";
import { createBotBrowserRuntime } from "./bot-browser-runtime";
import {
  BOT_BROWSER_SENTENCES,
  type BotBrowserRouteDeps,
  viewFor,
} from "./bot-browser-state";
import { personBrowserId, personBrowserInstallId } from "./person";
import {
  BROWSER_SENTENCES,
  type BrowserRouteDeps,
  CLEAR_TIMEOUT_MS,
  DEV_ACTOR_EMAIL,
  inBudget,
  isWebAddress,
  narrationOnServerClock,
} from "./routes-budget";
import { browserCaller, callFailed, computerRefusal } from "./routes-caller";
import { createBrowserConnector } from "./routes-connect";
import { createRealBrowserOpener } from "./routes-real";
import {
  browserState,
  createBrowserStateHelpers,
  narrationOf,
} from "./routes-state";

export interface BrowserRequestMeta {
  readonly actor: AppVariables["actor"];
  readonly origin?: string;
  readonly cookie?: string;
}

const asAsker = (m: BrowserRequestMeta) => ({
  actor: m.actor,
  origin: m.origin,
  cookie: m.cookie,
});

const errJson = (error: string, status: number) =>
  Response.json({ error }, { status });

const parseTabsBody = (rawBody: unknown, notWeb: string) => {
  const body = browserTabsRequestSchema.safeParse(rawBody);
  if (!body.success) return errJson("That tab could not be found.", 400);
  if (
    body.data.action === "new" &&
    body.data.url &&
    !isWebAddress(body.data.url)
  )
    return errJson(notWeb, 400);
  return body.data;
};

const parseNavigateBody = (rawBody: unknown, notWeb: string) => {
  const body = browserNavigateRequestSchema.safeParse(rawBody);
  if (!body.success) return errJson("Type an address.", 400);
  if ("url" in body.data && !isWebAddress(body.data.url))
    return errJson(notWeb, 400);
  return body.data;
};

const parseRecordingBody = (rawBody: unknown) => {
  const body = browserRecordingRequestSchema.safeParse(rawBody);
  return body.success
    ? body.data
    : errJson("Name what you are about to do.", 400);
};

export function createDirectPersonBrowserService(
  deps: Omit<BrowserRouteDeps, "requireUser">,
) {
  const fullDeps: BrowserRouteDeps = {
    ...deps,
    requireUser: async (_c, next) => next(),
  };
  const audit = recorderAudit(deps.auditStore);
  const ask = browserCaller(fullDeps);
  const notSetUp = deps.singleUser
    ? BROWSER_SENTENCES.notSetUpSingleUser
    : BROWSER_SENTENCES.notSetUp;
  const refused = (answer: { status: number; body: unknown }) =>
    computerRefusal(answer, {
      notSetUp,
      unreachable: BROWSER_SENTENCES.unreachable,
    });
  const unreachable = (error: unknown) =>
    callFailed(error, BROWSER_SENTENCES.unreachable);
  const state = createBrowserStateHelpers(fullDeps, ask);
  const openReal = createRealBrowserOpener(fullDeps, ask, refused, unreachable);
  const connector = createBrowserConnector({
    deps: fullDeps,
    ask,
    audit,
    state,
    refused,
    unreachable,
    notSetUp,
  });

  async function forward(
    userId: string,
    path: string,
    body: unknown,
    answer: (reported: BrowserState | null) => Promise<unknown> = async (
      reported,
    ) => (reported ? state.view(userId, reported) : state.currentState(userId)),
  ): Promise<Response> {
    const computerId = personBrowserId(userId);
    const computers = deps.computers;
    if (!computers) return errJson(state.unavailable, 503);
    let taken: { status: number; body: unknown };
    try {
      const base = await inBudget(computers.locate(computerId), "locate");
      taken = await ask(base, computerId, path, { body });
    } catch (error) {
      return unreachable(error);
    }
    if (taken.status < 200 || taken.status >= 300) return refused(taken);
    return Response.json(await answer(browserState(taken.body)));
  }

  return {
    getState: (userId: string) => state.apiState(userId),

    async open(meta: BrowserRequestMeta): Promise<Response> {
      if (deps.computers?.shows === "native") {
        const real = await openReal(meta.actor.id);
        if (real) return real;
      }
      const computerId = personBrowserId(meta.actor.id);
      const connected = await connector.connect(asAsker(meta));
      if (!connected.ok) return connected.response;
      const reported = connected.state;
      const browser = reported?.browser;
      const window = reported?.window;
      const narration = reported ? narrationOf(reported) : undefined;
      if (!browser || !window || !narration)
        return errJson(BROWSER_SENTENCES.unclear, 502);
      const answer: BrowserOpenResponse = {
        ok: true,
        computerId,
        browser,
        window,
        narration,
      };
      return Response.json(answer);
    },

    async tabs(userId: string, rawBody: unknown): Promise<Response> {
      const parsed = parseTabsBody(rawBody, BROWSER_SENTENCES.notWeb);
      return parsed instanceof Response
        ? parsed
        : forward(userId, browserComputerPaths.tabs, parsed);
    },

    async navigate(userId: string, rawBody: unknown): Promise<Response> {
      const parsed = parseNavigateBody(rawBody, BROWSER_SENTENCES.notWeb);
      return parsed instanceof Response
        ? parsed
        : forward(userId, browserComputerPaths.navigate, parsed);
    },

    async recording(
      meta: BrowserRequestMeta,
      rawBody: unknown,
    ): Promise<Response> {
      const parsed = parseRecordingBody(rawBody);
      if (parsed instanceof Response) return parsed;
      if (parsed.action === "start") {
        const instead = await connector.connectedForRecording(asAsker(meta));
        if (instead) return instead;
      }
      return forward(meta.actor.id, browserComputerPaths.recording, parsed);
    },

    async narration(userId: string, rawRequest: Request): Promise<Response> {
      const read = await narrationOnServerClock(rawRequest);
      if (!read.ok) return errJson(read.error, 400);
      return forward(
        userId,
        browserComputerPaths.narration,
        read.narration,
        async () => ({ ok: true }),
      );
    },

    close: (userId: string): Promise<Response> =>
      forward(userId, browserComputerPaths.close, {}),

    async clear(
      meta: BrowserRequestMeta,
      auditStore?: AuditStore,
    ): Promise<Response> {
      const { actor } = meta;
      const computerId = personBrowserId(actor.id);
      const computers = deps.computers;
      if (!computers) return errJson(state.unavailable, 503);
      let base: string;
      let answer: { status: number; body: unknown };
      let wasOpen: boolean;
      try {
        base = await inBudget(computers.locate(computerId), "locate");
        const before = await state.askState(base, computerId);
        wasOpen =
          before === "silent" ||
          (typeof before === "object" && before.state.open);
        answer = await ask(base, computerId, browserComputerPaths.clear, {
          method: "POST",
          timeoutMs: CLEAR_TIMEOUT_MS,
        });
      } catch (error) {
        return unreachable(error);
      }
      if (answer.status < 200 || answer.status >= 300) return refused(answer);
      if (auditStore) {
        try {
          await recordAuditEvent(auditStore, {
            eventType: "computer.browser_cleared",
            targetType: "computer",
            targetId: computerId,
            ...(actor.email === DEV_ACTOR_EMAIL
              ? {}
              : { actorUserId: actor.id }),
            payload: {
              actor: actor.id,
              reason:
                "the person cleared their own browser: its cookies, saved passwords, history and site storage",
            },
          });
        } catch (error) {
          console.error(
            JSON.stringify({
              type: "browser-cleared-not-recorded",
              error: reasonWithoutStatement(error),
            }),
          );
          return errJson(BROWSER_SENTENCES.clearedNotFinished, 500);
        }
      }
      try {
        const installId = personBrowserInstallId(computerId);
        for (const connection of await deps.recorder.connections.list(actor.id))
          if (connection.installId === installId)
            await deps.recorder.connections.revoke(
              actor.id,
              connection.id,
              "cleared",
            );
      } catch {
        return errJson(BROWSER_SENTENCES.clearedNotFinished, 500);
      }
      if (!wasOpen) return Response.json(await state.currentState(actor.id));
      const opened = await connector.connect(asAsker(meta));
      if (!opened.ok) return Response.json(await state.currentState(actor.id));
      return Response.json(
        opened.state
          ? await state.view(actor.id, opened.state)
          : await state.currentState(actor.id),
      );
    },
  };
}

export function createDirectBotBrowserService(deps: BotBrowserRouteDeps) {
  const runtime = createBotBrowserRuntime(deps);
  const recording = createBotBrowserRecording(deps, runtime);

  return {
    async get(actor: AppVariables["actor"], botId: string): Promise<Response> {
      const seat = await runtime.seatFor(botId, actor);
      const seen = await runtime.look(seat);
      if (seen.slow) return runtime.tooSlow();
      await runtime.settle(seat, seen);
      return Response.json(
        viewFor(actor.id, seen.control, seen.state, deps.recordRefused),
      );
    },

    async tabs(
      actor: AppVariables["actor"],
      botId: string,
      rawBody: unknown,
    ): Promise<Response> {
      const parsed = parseTabsBody(rawBody, BOT_BROWSER_SENTENCES.notWeb);
      return parsed instanceof Response
        ? parsed
        : runtime.drive(
            await runtime.seatFor(botId, actor),
            actor.id,
            botBrowserComputerPaths.tabs,
            parsed,
          );
    },

    async navigate(
      actor: AppVariables["actor"],
      botId: string,
      rawBody: unknown,
    ): Promise<Response> {
      const parsed = parseNavigateBody(rawBody, BOT_BROWSER_SENTENCES.notWeb);
      return parsed instanceof Response
        ? parsed
        : runtime.drive(
            await runtime.seatFor(botId, actor),
            actor.id,
            botBrowserComputerPaths.navigate,
            parsed,
          );
    },

    async recording(
      meta: BrowserRequestMeta,
      botId: string,
      rawBody: unknown,
    ): Promise<Response> {
      const parsed = parseRecordingBody(rawBody);
      if (parsed instanceof Response) return parsed;
      const seat = await runtime.seatFor(botId, meta.actor);
      return parsed.action === "stop"
        ? recording.stop(seat, meta.actor.id)
        : recording.start(seat, meta, parsed);
    },

    async narration(
      actor: AppVariables["actor"],
      botId: string,
      rawRequest: Request,
    ): Promise<Response> {
      const read = await narrationOnServerClock(rawRequest);
      if (!read.ok) return errJson(read.error, 400);
      const seat = await runtime.seatFor(botId, actor);
      let base: string;
      try {
        base = await runtime.where(seat);
      } catch (error) {
        return runtime.failed(error);
      }
      const { state, slow } = await runtime.report(base, seat);
      if (!state && slow) return runtime.tooSlow();
      if (state?.recordingBy !== actor.id) {
        return errJson(
          state?.recordingBy
            ? BOT_BROWSER_SENTENCES.someoneElses
            : BOT_BROWSER_SENTENCES.nothingRecording,
          409,
        );
      }
      let taken: { status: number; body: unknown };
      try {
        taken = await runtime.ask(
          base,
          seat,
          botBrowserComputerPaths.narration,
          {
            body: read.narration,
          },
        );
      } catch (error) {
        return runtime.failed(error);
      }
      return taken.status < 200 || taken.status >= 300
        ? runtime.refused(taken)
        : Response.json({ ok: true });
    },

    clear: async (
      actor: AppVariables["actor"],
      botId: string,
    ): Promise<Response> =>
      recording.clear(await runtime.seatFor(botId, actor), actor),

    wheelReturned: runtime.wheelReturned,
    wheelMayHaveReturned: runtime.wheelMayHaveReturned,
  };
}
