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

const toAsker = (m: BrowserRequestMeta) => ({
  actor: m.actor,
  origin: m.origin,
  cookie: m.cookie,
});

const errJson = (error: string, status: number) =>
  Response.json({ error }, { status });

const parseTabsBody = (raw: unknown, notWeb: string) => {
  const b = browserTabsRequestSchema.safeParse(raw);
  if (!b.success) return errJson("That tab could not be found.", 400);
  return b.data.action === "new" && b.data.url && !isWebAddress(b.data.url)
    ? errJson(notWeb, 400)
    : b.data;
};

const parseNavigateBody = (raw: unknown, notWeb: string) => {
  const b = browserNavigateRequestSchema.safeParse(raw);
  if (!b.success) return errJson("Type an address.", 400);
  return "url" in b.data && !isWebAddress(b.data.url)
    ? errJson(notWeb, 400)
    : b.data;
};

const parseRecordingBody = (raw: unknown) => {
  const b = browserRecordingRequestSchema.safeParse(raw);
  return b.success ? b.data : errJson("Name what you are about to do.", 400);
};

export function createDirectPersonBrowserService(
  deps: Omit<BrowserRouteDeps, "requireUser">,
) {
  const fullDeps: BrowserRouteDeps = {
    ...deps,
    requireUser: async (_c, next) => next(),
  };
  const ask = browserCaller(fullDeps);
  const notSetUp = deps.singleUser
    ? BROWSER_SENTENCES.notSetUpSingleUser
    : BROWSER_SENTENCES.notSetUp;
  const refused = (ans: { status: number; body: unknown }) =>
    computerRefusal(ans, {
      notSetUp,
      unreachable: BROWSER_SENTENCES.unreachable,
    });
  const unreachable = (err: unknown) =>
    callFailed(err, BROWSER_SENTENCES.unreachable);
  const state = createBrowserStateHelpers(fullDeps, ask);
  const openReal = createRealBrowserOpener(fullDeps, ask, refused, unreachable);
  const connector = createBrowserConnector({
    deps: fullDeps,
    ask,
    audit: recorderAudit(deps.auditStore),
    state,
    refused,
    unreachable,
    notSetUp,
  });

  async function forward(
    userId: string,
    path: string,
    body: unknown,
    answer: (reported: BrowserState | null) => Promise<unknown> = async (r) =>
      r ? state.view(userId, r) : state.currentState(userId),
  ): Promise<Response> {
    const computerId = personBrowserId(userId);
    if (!deps.computers) return errJson(state.unavailable, 503);
    let taken: { status: number; body: unknown };
    try {
      const base = await inBudget(deps.computers.locate(computerId), "locate");
      taken = await ask(base, computerId, path, { body });
    } catch (error) {
      return unreachable(error);
    }
    return taken.status < 200 || taken.status >= 300
      ? refused(taken)
      : Response.json(await answer(browserState(taken.body)));
  }

  return {
    getState: (userId: string) => state.apiState(userId),

    async open(meta: BrowserRequestMeta): Promise<Response> {
      if (deps.computers?.shows === "native") {
        const real = await openReal(meta.actor.id);
        if (real) return real;
      }
      const computerId = personBrowserId(meta.actor.id);
      const connected = await connector.connect(toAsker(meta));
      if (!connected.ok) return connected.response;
      const reported = connected.state;
      const narration = reported ? narrationOf(reported) : undefined;
      if (!reported?.browser || !reported.window || !narration)
        return errJson(BROWSER_SENTENCES.unclear, 502);
      return Response.json({
        ok: true,
        computerId,
        browser: reported.browser,
        window: reported.window,
        narration,
      } satisfies BrowserOpenResponse);
    },

    tabs: (userId: string, rawBody: unknown): Promise<Response> => {
      const p = parseTabsBody(rawBody, BROWSER_SENTENCES.notWeb);
      return p instanceof Response
        ? Promise.resolve(p)
        : forward(userId, browserComputerPaths.tabs, p);
    },

    navigate: (userId: string, rawBody: unknown): Promise<Response> => {
      const p = parseNavigateBody(rawBody, BROWSER_SENTENCES.notWeb);
      return p instanceof Response
        ? Promise.resolve(p)
        : forward(userId, browserComputerPaths.navigate, p);
    },

    async recording(
      meta: BrowserRequestMeta,
      rawBody: unknown,
    ): Promise<Response> {
      const p = parseRecordingBody(rawBody);
      if (p instanceof Response) return p;
      if (p.action === "start") {
        const instead = await connector.connectedForRecording(toAsker(meta));
        if (instead) return instead;
      }
      return forward(meta.actor.id, browserComputerPaths.recording, p);
    },

    async narration(userId: string, rawRequest: Request): Promise<Response> {
      const read = await narrationOnServerClock(rawRequest);
      return read.ok
        ? forward(
            userId,
            browserComputerPaths.narration,
            read.narration,
            async () => ({ ok: true }),
          )
        : errJson(read.error, 400);
    },

    close: (userId: string): Promise<Response> =>
      forward(userId, browserComputerPaths.close, {}),

    async clear(
      meta: BrowserRequestMeta,
      auditStore?: AuditStore,
    ): Promise<Response> {
      const { actor } = meta;
      const computerId = personBrowserId(actor.id);
      if (!deps.computers) return errJson(state.unavailable, 503);
      let ans: { status: number; body: unknown };
      let wasOpen: boolean;
      try {
        const base = await inBudget(
          deps.computers.locate(computerId),
          "locate",
        );
        const before = await state.askState(base, computerId);
        wasOpen =
          before === "silent" ||
          (typeof before === "object" && before.state.open);
        ans = await ask(base, computerId, browserComputerPaths.clear, {
          method: "POST",
          timeoutMs: CLEAR_TIMEOUT_MS,
        });
      } catch (error) {
        return unreachable(error);
      }
      if (ans.status < 200 || ans.status >= 300) return refused(ans);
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
        for (const conn of await deps.recorder.connections.list(actor.id))
          if (conn.installId === installId)
            await deps.recorder.connections.revoke(
              actor.id,
              conn.id,
              "cleared",
            );
      } catch {
        return errJson(BROWSER_SENTENCES.clearedNotFinished, 500);
      }
      if (!wasOpen) return Response.json(await state.currentState(actor.id));
      const opened = await connector.connect(toAsker(meta));
      return Response.json(
        opened.ok && opened.state
          ? await state.view(actor.id, opened.state)
          : await state.currentState(actor.id),
      );
    },
  };
}

export function createDirectBotBrowserService(deps: BotBrowserRouteDeps) {
  const runtime = createBotBrowserRuntime(deps);
  const recording = createBotBrowserRecording(deps, runtime);

  const drive = async (
    actor: AppVariables["actor"],
    botId: string,
    path: string,
    parsed: unknown,
  ): Promise<Response> =>
    parsed instanceof Response
      ? parsed
      : runtime.drive(
          await runtime.seatFor(botId, actor),
          actor.id,
          path,
          parsed,
        );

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

    tabs: (actor: AppVariables["actor"], botId: string, rawBody: unknown) =>
      drive(
        actor,
        botId,
        botBrowserComputerPaths.tabs,
        parseTabsBody(rawBody, BOT_BROWSER_SENTENCES.notWeb),
      ),

    navigate: (actor: AppVariables["actor"], botId: string, rawBody: unknown) =>
      drive(
        actor,
        botId,
        botBrowserComputerPaths.navigate,
        parseNavigateBody(rawBody, BOT_BROWSER_SENTENCES.notWeb),
      ),

    async recording(
      meta: BrowserRequestMeta,
      botId: string,
      rawBody: unknown,
    ): Promise<Response> {
      const p = parseRecordingBody(rawBody);
      if (p instanceof Response) return p;
      const seat = await runtime.seatFor(botId, meta.actor);
      return p.action === "stop"
        ? recording.stop(seat, meta.actor.id)
        : recording.start(seat, meta, p);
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
      if (state?.recordingBy !== actor.id)
        return errJson(
          state?.recordingBy
            ? BOT_BROWSER_SENTENCES.someoneElses
            : BOT_BROWSER_SENTENCES.nothingRecording,
          409,
        );
      try {
        const taken = await runtime.ask(
          base,
          seat,
          botBrowserComputerPaths.narration,
          { body: read.narration },
        );
        return taken.status < 200 || taken.status >= 300
          ? runtime.refused(taken)
          : Response.json({ ok: true });
      } catch (error) {
        return runtime.failed(error);
      }
    },

    clear: async (actor: AppVariables["actor"], botId: string) =>
      recording.clear(await runtime.seatFor(botId, actor), actor),

    wheelReturned: runtime.wheelReturned,
    wheelMayHaveReturned: runtime.wheelMayHaveReturned,
  };
}
