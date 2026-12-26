import { computerAccessCheck } from "../../agents/computer-access";
import type { AgentProfileStore } from "../../agents/profile-store";
import type { AuditStore } from "../../audit/sink";
import type { BotBrowserRouteDeps } from "../../browser/bot-browser-state";
import {
  createDirectBotBrowserService,
  createDirectPersonBrowserService,
} from "../../browser/direct-service";
import type { BrowserRouteDeps } from "../../browser/routes";
import type { ComputerGateway } from "../../computer/gateway";
import * as O from "../org";

const route = O.tagOp("Browsers");

const NO_COMP = "This Supabots has no computer set up for its Bots.";
const NO_BROWSER = "This Supabots has no browser set up for people.";

export interface BrowsersRouteDeps {
  computerGateway?: ComputerGateway;
  agentProfileStore?: AgentProfileStore;
  auditStore?: AuditStore;
  coworker?: {
    browser?: Omit<BrowserRouteDeps, "requireUser" | "auditStore">;
    botBrowser?: Omit<
      BotBrowserRouteDeps,
      "gateway" | "auditStore" | "botName"
    >;
  };
}

/** Org-scoped Bot Browser & Person Browser routes (13 chained routes). */
export function createBrowsersRoutes(deps: BrowsersRouteDeps) {
  const canUseBot = deps.agentProfileStore
    ? computerAccessCheck(deps.agentProfileStore)
    : async () => true;
  const botSvc =
    deps.computerGateway && deps.coworker?.botBrowser
      ? createDirectBotBrowserService({
          ...deps.coworker.botBrowser,
          gateway: deps.computerGateway,
          auditStore: deps.auditStore,
          ...(deps.agentProfileStore
            ? {
                botName: async (actor, id) =>
                  (await deps.agentProfileStore?.get(actor, id))?.name ?? null,
              }
            : {}),
        })
      : null;
  const personSvc = deps.coworker?.browser
    ? createDirectPersonBrowserService({
        ...deps.coworker.browser,
        auditStore: deps.auditStore,
      })
    : null;

  const meta = (c: O.OrgContext) => ({
    actor: c.var.actor,
    origin: c.req.header("origin"),
    cookie: c.req.header("cookie"),
  });

  async function runBot(
    c: O.OrgContext,
    fn: (s: NonNullable<typeof botSvc>, id: string) => Promise<Response>,
  ) {
    if (!botSvc) return O.unavail(c, NO_COMP, "computer_not_configured");
    const id = c.req.param("botId") ?? "";
    if (!(await canUseBot(c.var.actor, id)))
      return O.problem(c, 404, "There is no such Bot.");
    return O.forwardJson(c, await fn(botSvc, id));
  }

  async function runPerson(
    c: O.OrgContext,
    fn: (s: NonNullable<typeof personSvc>) => Promise<Response>,
  ) {
    return personSvc
      ? O.forwardJson(c, await fn(personSvc))
      : O.unavail(c, NO_BROWSER, "browser_not_configured");
  }

  return O.orgFactory
    .createApp()
    .get("/computers/:botId/browser", route("getBotBrowser"), (c) =>
      botSvc
        ? runBot(c, (s, id) => s.get(c.var.actor, id))
        : c.json(
            { open: false, tabs: [], mine: false, recordingIsMine: false },
            200,
          ),
    )
    .post(
      "/computers/:botId/browser/tabs",
      route("changeBotBrowserTabs"),
      (c) =>
        runBot(c, async (s, id) =>
          s.tabs(c.var.actor, id, await O.readJsonBody(c)),
        ),
    )
    .post(
      "/computers/:botId/browser/navigate",
      route("navigateBotBrowser"),
      (c) =>
        runBot(c, async (s, id) =>
          s.navigate(c.var.actor, id, await O.readJsonBody(c)),
        ),
    )
    .post(
      "/computers/:botId/browser/recording",
      route("recordInBotBrowser"),
      (c) =>
        runBot(c, async (s, id) =>
          s.recording(meta(c), id, await O.readJsonBody(c)),
        ),
    )
    .post(
      "/computers/:botId/browser/narration",
      route("narrateInBotBrowser"),
      (c) => runBot(c, (s, id) => s.narration(c.var.actor, id, c.req.raw)),
    )
    .post("/computers/:botId/browser/clear", route("clearBotBrowser"), (c) =>
      runBot(c, (s, id) => s.clear(c.var.actor, id)),
    )
    .get(
      "/people/:personId/browser",
      route("getPersonBrowser"),
      O.selfOnlyMw,
      async (c) =>
        c.json(
          personSvc
            ? await personSvc.getState(c.var.actor.id)
            : { open: false, tabs: [], available: false, computerId: "" },
          200,
        ),
    )
    .post(
      "/people/:personId/browser/open",
      route("openPersonBrowser"),
      O.selfOnlyMw,
      (c) => runPerson(c, (s) => s.open(meta(c))),
    )
    .post(
      "/people/:personId/browser/tabs",
      route("changePersonBrowserTabs"),
      O.selfOnlyMw,
      (c) =>
        runPerson(c, async (s) =>
          s.tabs(c.var.actor.id, await O.readJsonBody(c)),
        ),
    )
    .post(
      "/people/:personId/browser/navigate",
      route("navigatePersonBrowser"),
      O.selfOnlyMw,
      (c) =>
        runPerson(c, async (s) =>
          s.navigate(c.var.actor.id, await O.readJsonBody(c)),
        ),
    )
    .post(
      "/people/:personId/browser/recording",
      route("recordInPersonBrowser"),
      O.selfOnlyMw,
      (c) =>
        runPerson(c, async (s) =>
          s.recording(meta(c), await O.readJsonBody(c)),
        ),
    )
    .post(
      "/people/:personId/browser/narration",
      route("narrateInPersonBrowser"),
      O.selfOnlyMw,
      (c) => runPerson(c, (s) => s.narration(c.var.actor.id, c.req.raw)),
    )
    .post(
      "/people/:personId/browser/clear",
      route("clearPersonBrowser"),
      O.selfOnlyMw,
      (c) => runPerson(c, (s) => s.clear(meta(c), deps.auditStore)),
    );
}

export type BrowsersRoutes = ReturnType<typeof createBrowsersRoutes>;
