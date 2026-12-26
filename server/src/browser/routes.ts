import { type Context, Hono } from "hono";
import type { AppVariables } from "../auth/guards";
import { createDirectPersonBrowserService } from "./direct-service";
import {
  ACTIVITY_STALE_MS,
  BrowserCallError,
  type BrowserComputers,
  type BrowserRouteDeps,
  browserRequestSeconds,
  CALL_BUDGET_MS,
  CALL_TIMEOUT_MS,
  inBudget,
  isWebAddress,
  jsonOnly,
  narrationOnServerClock,
  OPEN_BUDGET_MS,
  OPENBOT_BROWSER_LABEL,
  requestSecondsFor,
  STATE_TIMEOUT_MS,
  smallBody,
  stampNarrationArrival,
  withBudget,
} from "./routes-budget";
import {
  browserConnectionRevoked,
  callFailed,
  computerCaller,
  computerRefusal,
} from "./routes-caller";
import { realBrowserOf } from "./routes-real";
import { browserState, newestActivity } from "./routes-state";

export {
  ACTIVITY_STALE_MS,
  BrowserCallError,
  type BrowserComputers,
  type BrowserRouteDeps,
  browserConnectionRevoked,
  browserRequestSeconds,
  browserState,
  CALL_BUDGET_MS,
  CALL_TIMEOUT_MS,
  callFailed,
  computerCaller,
  computerRefusal,
  inBudget,
  isWebAddress,
  jsonOnly,
  narrationOnServerClock,
  newestActivity,
  OPEN_BUDGET_MS,
  OPENBOT_BROWSER_LABEL,
  realBrowserOf,
  requestSecondsFor,
  STATE_TIMEOUT_MS,
  smallBody,
  stampNarrationArrival,
  withBudget,
};

function metaOf(context: Context<{ Variables: AppVariables }>) {
  return {
    actor: context.var.actor,
    origin: context.req.header("origin"),
    cookie: context.req.header("cookie"),
  };
}

export function createBrowserRoutes(deps: BrowserRouteDeps) {
  const routes = new Hono<{ Variables: AppVariables }>();
  const service = createDirectPersonBrowserService(deps);
  const openBudget = withBudget(deps.budgetMs?.open ?? OPEN_BUDGET_MS);
  const callBudget = withBudget(deps.budgetMs?.call ?? CALL_BUDGET_MS);

  routes.get("/", deps.requireUser, async (c) =>
    c.json(await service.getState(c.var.actor.id)),
  );
  routes.post("/open", openBudget, deps.requireUser, (c) =>
    service.open(metaOf(c)),
  );
  routes.post(
    "/recording",
    openBudget,
    deps.requireUser,
    jsonOnly,
    smallBody,
    async (c) =>
      service.recording(metaOf(c), await c.req.json().catch(() => null)),
  );
  routes.post(
    "/narration",
    callBudget,
    stampNarrationArrival,
    deps.requireUser,
    jsonOnly,
    smallBody,
    (c) => service.narration(c.var.actor.id, c.req.raw),
  );
  routes.post(
    "/tabs",
    callBudget,
    deps.requireUser,
    jsonOnly,
    smallBody,
    async (c) =>
      service.tabs(c.var.actor.id, await c.req.json().catch(() => null)),
  );
  routes.post(
    "/navigate",
    callBudget,
    deps.requireUser,
    jsonOnly,
    smallBody,
    async (c) =>
      service.navigate(c.var.actor.id, await c.req.json().catch(() => null)),
  );
  routes.post("/close", callBudget, deps.requireUser, (c) =>
    service.close(c.var.actor.id),
  );
  routes.post("/clear", openBudget, deps.requireUser, (c) =>
    service.clear(metaOf(c), deps.auditStore),
  );

  return routes;
}
