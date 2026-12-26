import { afterExposureChange } from "../../plugins/exposure-change";
import type { SharedUseStore } from "../../plugins/shared-use-store";
import type { ResponsibilityBindingStore } from "../../responsibilities/bindings";
import { inboundAddressFor } from "../../responsibilities/email";
import type {
  TriggerRecord,
  TriggerStore,
} from "../../responsibilities/triggers";
import * as O from "../org";
import { mapGoalError, sharedAppsSpread } from "./goals.routes";

const route = O.tagOp("Goals");

function toTrigger(t: TriggerRecord, emailDomain?: string | null) {
  const { responsibilityId, ...rest } = t;
  return {
    ...rest,
    goalId: responsibilityId,
    path:
      t.kind === "email" || t.kind === "slack"
        ? null
        : `/api/events/triggers/${t.id}`,
    address:
      t.kind === "email" && emailDomain
        ? inboundAddressFor(t.id, emailDomain)
        : null,
    ...(t.kind === "email" ? { emailConfigured: Boolean(emailDomain) } : {}),
  };
}

function toGithubSource(row: object) {
  const r = row as Record<string, unknown>;
  const id = String(r.id);
  return {
    id,
    source: "github" as const,
    repository: String(r.repository ?? ""),
    createdAt: O.toIsoString(r.createdAt) ?? O.EPOCH_ISO,
    webhookPath:
      typeof r.webhookPath === "string"
        ? r.webhookPath
        : `/api/events/github/${id}`,
  };
}

export interface GoalTriggersRouteDeps {
  coworker?: {
    responsibilities?: {
      bindings: ResponsibilityBindingStore;
      triggers?: { store: TriggerStore; emailDomain: string | null };
    };
    shared?: { use: SharedUseStore };
  };
}

/** Org-scoped Goal Triggers & GitHub Event Sources routes (11 chained routes). */
export function createGoalTriggersRoutes(deps: GoalTriggersRouteDeps) {
  const triggers = deps.coworker?.responsibilities?.triggers;
  const bindings = deps.coworker?.responsibilities?.bindings;
  const sharedUse = deps.coworker?.shared?.use;
  const runT = O.svcRunner(
    triggers,
    "Goal triggers aren't available on this deployment.",
    mapGoalError,
  );
  const runG = O.svcRunner(
    bindings,
    "GitHub event sources aren't available on this deployment.",
    mapGoalError,
  );
  const exposure = async (c: O.OrgContext, goalId: string) => {
    const botId = await sharedUse?.botForResponsibility(goalId);
    return sharedAppsSpread(
      botId
        ? await afterExposureChange(sharedUse, c.var.actor, botId)
        : undefined,
    );
  };
  const toggle = (c: O.OrgContext, enabled: boolean) =>
    runT(c, async (t) =>
      c.json(
        {
          trigger: toTrigger(
            await t.store.setEnabled(
              c.var.actor.id,
              c.req.param("goalTriggerId") ?? "",
              enabled,
            ),
            t.emailDomain,
          ),
        },
        200,
      ),
    );

  return O.orgFactory
    .createApp()
    .get("/goals/:goalId/triggers", route("listGoalTriggers"), (c) =>
      !triggers
        ? c.json({ triggers: [], nextCursor: null }, 200)
        : runT(c, async (t) =>
            c.json(
              {
                triggers: (
                  await t.store.list(c.var.actor.id, c.req.param("goalId"))
                ).map((x) => toTrigger(x, t.emailDomain)),
                nextCursor: null,
              },
              200,
            ),
          ),
    )
    .post("/goals/:goalId/triggers", route("createGoalTrigger", 201), (c) =>
      runT(c, async (t) => {
        const body = await O.readJsonObject(c);
        if (!body || !("config" in body))
          return O.problem(c, 400, "Supply a trigger config.");
        const goalId = c.req.param("goalId");
        const created = await t.store.create(c.var.actor.id, goalId, {
          config: body.config,
          secret:
            typeof body.secret === "string" && body.secret
              ? body.secret
              : undefined,
        });
        return c.json(
          {
            trigger: toTrigger(created.trigger, t.emailDomain),
            secret: created.secret ?? null,
            ...(await exposure(c, goalId)),
          },
          201,
        );
      }),
    )
    .patch(
      "/goals/:goalId/triggers/:goalTriggerId",
      route("updateGoalTrigger"),
      (c) =>
        runT(c, async (t) => {
          const body = await O.readJsonObject(c);
          if (!body || !("config" in body))
            return O.problem(c, 400, "Supply a trigger config.");
          const updated = await t.store.update(
            c.var.actor.id,
            c.req.param("goalTriggerId"),
            { config: body.config },
          );
          return c.json(
            {
              trigger: toTrigger(updated, t.emailDomain),
              ...(await exposure(c, updated.responsibilityId)),
            },
            200,
          );
        }),
    )
    .delete(
      "/goals/:goalId/triggers/:goalTriggerId",
      route("deleteGoalTrigger", 204),
      (c) =>
        runT(c, async (t) => {
          await t.store.remove(c.var.actor.id, c.req.param("goalTriggerId"));
          return c.body(null, 204);
        }),
    )
    .post(
      "/goals/:goalId/triggers/:goalTriggerId/enable",
      route("enableGoalTrigger"),
      (c) => toggle(c, true),
    )
    .post(
      "/goals/:goalId/triggers/:goalTriggerId/disable",
      route("disableGoalTrigger"),
      (c) => toggle(c, false),
    )
    .get(
      "/goals/:goalId/triggers/:goalTriggerId/secret",
      route("getGoalTriggerSecret"),
      (c) =>
        runT(c, async (t) =>
          c.json(
            {
              secret:
                (await t.store.revealSecret(
                  c.var.actor.id,
                  c.req.param("goalTriggerId"),
                )) ?? null,
            },
            200,
          ),
        ),
    )
    .post(
      "/goals/:goalId/triggers/:goalTriggerId/replace-secret",
      route("replaceGoalTriggerSecret"),
      (c) =>
        runT(c, async (t) => {
          const body = await O.readJsonObject(c);
          const r = await t.store.setSecret(
            c.var.actor.id,
            c.req.param("goalTriggerId"),
            typeof body?.secret === "string" ? body.secret : undefined,
          );
          return c.json(
            {
              trigger: toTrigger(r.trigger, t.emailDomain),
              secret: r.secret ?? null,
            },
            200,
          );
        }),
    )
    .get("/github-event-sources", route("listGithubEventSources"), (c) =>
      !bindings
        ? c.json({ githubEventSources: [], nextCursor: null }, 200)
        : runG(c, async (b) =>
            c.json(
              {
                githubEventSources: (await b.list(c.var.actor.id)).map(
                  toGithubSource,
                ),
                nextCursor: null,
              },
              200,
            ),
          ),
    )
    .post("/github-event-sources", route("createGithubEventSource", 201), (c) =>
      runG(c, async (b) => {
        const body = await O.readJsonObject(c);
        if (
          typeof body?.repository !== "string" ||
          typeof body?.secret !== "string"
        )
          return O.problem(c, 400, "Supply a repository and webhook secret.");
        const binding = await b.create(c.var.actor.id, {
          repository: body.repository,
          secret: body.secret,
        });
        return c.json({ githubEventSource: toGithubSource(binding) }, 201);
      }),
    )
    .delete(
      "/github-event-sources/:githubEventSourceId",
      route("deleteGithubEventSource", 204),
      (c) =>
        runG(c, async (b) => {
          await b.remove(c.var.actor.id, c.req.param("githubEventSourceId"));
          return c.body(null, 204);
        }),
    );
}

export type GoalTriggersRoutes = ReturnType<typeof createGoalTriggersRoutes>;
