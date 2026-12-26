import { Hono } from "hono";
import type { AppVariables } from "../auth/guards";
import {
  BAR_BUDGET_MS,
  type BotBrowser,
  type BotBrowserRouteDeps,
  botBrowserInstallId,
  botBrowserNetwork,
  botBrowserRequestSeconds,
  CLEAR_BUDGET_MS,
  READ_BUDGET_MS,
  RECORDING_BUDGET_MS,
} from "./bot-browser-state";
import { createDirectBotBrowserService } from "./direct-service";
import { jsonOnly, smallBody, withBudget } from "./routes-budget";

export {
  type BotBrowser,
  type BotBrowserRouteDeps,
  botBrowserInstallId,
  botBrowserNetwork,
  botBrowserRequestSeconds,
};

export function createBotBrowser(deps: BotBrowserRouteDeps): BotBrowser {
  const routes = new Hono<{ Variables: AppVariables }>();
  const service = createDirectBotBrowserService(deps);

  const readBudget = withBudget(deps.budgetMs?.read ?? READ_BUDGET_MS);
  const recordingBudget = withBudget(
    deps.budgetMs?.recording ?? RECORDING_BUDGET_MS,
  );
  const barBudget = withBudget(deps.budgetMs?.bar ?? BAR_BUDGET_MS);
  const clearBudget = withBudget(deps.budgetMs?.clear ?? CLEAR_BUDGET_MS);

  routes.get("/", readBudget, (c) =>
    service.get(c.var.actor, c.req.param("botId") ?? ""),
  );
  routes.post("/tabs", barBudget, jsonOnly, smallBody, async (c) =>
    service.tabs(
      c.var.actor,
      c.req.param("botId") ?? "",
      await c.req.json().catch(() => null),
    ),
  );
  routes.post("/navigate", barBudget, jsonOnly, smallBody, async (c) =>
    service.navigate(
      c.var.actor,
      c.req.param("botId") ?? "",
      await c.req.json().catch(() => null),
    ),
  );
  routes.post(
    "/recording",
    recordingBudget,
    jsonOnly,
    smallBody,
    async (c) =>
      service.recording(
        {
          actor: c.var.actor,
          origin: c.req.header("origin"),
          cookie: c.req.header("cookie"),
        },
        c.req.param("botId") ?? "",
        await c.req.json().catch(() => null),
      ),
  );
  routes.post("/narration", barBudget, jsonOnly, smallBody, (c) =>
    service.narration(c.var.actor, c.req.param("botId") ?? "", c.req.raw),
  );
  routes.post("/clear", clearBudget, (c) =>
    service.clear(c.var.actor, c.req.param("botId") ?? ""),
  );

  return {
    routes,
    wheelReturned: service.wheelReturned,
    wheelMayHaveReturned: service.wheelMayHaveReturned,
  };
}
