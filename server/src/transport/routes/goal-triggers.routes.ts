import { z } from "zod";
import { afterExposureChange } from "../../plugins/exposure-change";
import type { SharedUseStore } from "../../plugins/shared-use-store";
import type { ResponsibilityBindingStore } from "../../responsibilities/bindings";
import { inboundAddressFor } from "../../responsibilities/email";
import type {
  TriggerRecord,
  TriggerStore,
} from "../../responsibilities/triggers";
import * as O from "../org";
import * as S from "../schemas";
import { mapGoalError, sharedAppsSpread } from "./goals.routes";

const r = O.tagOp("Goals");
const triggerSchema = z.object({
  id: z.string(),
  goalId: z.string(),
  kind: z.string(),
  path: z.string().nullable(),
  address: z.string().nullable(),
});
const triggersPage = S.pageSchema("triggers", triggerSchema);
const triggerWrap = S.wrapSchema("trigger", triggerSchema);
const triggerReq = z.object({
  config: z.unknown(),
  secret: z.string().optional(),
});
const secretRes = z.object({ secret: z.string().nullable() });
const ghSourceSchema = z.object({
  id: z.string(),
  source: z.literal("github"),
  repository: z.string(),
  createdAt: z.string(),
  webhookPath: z.string(),
});
const ghSourcesPage = S.pageSchema("githubEventSources", ghSourceSchema);
const ghSourceReq = z.object({ repository: z.string(), secret: z.string() });
const ghSourceWrap = S.wrapSchema("githubEventSource", ghSourceSchema);
const T = "/goals/:goalId/triggers";
const TI = `${T}/:goalTriggerId`;
const G = "/github-event-sources";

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
  const rec = row as Record<string, unknown>;
  const id = String(rec.id);
  return {
    id,
    source: "github" as const,
    repository: String(rec.repository ?? ""),
    createdAt: O.toIsoString(rec.createdAt) ?? O.EPOCH_ISO,
    webhookPath:
      typeof rec.webhookPath === "string"
        ? rec.webhookPath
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
    const ex = botId
      ? await afterExposureChange(sharedUse, c.var.actor, botId)
      : undefined;
    return sharedAppsSpread(ex);
  };
  const toggle = (c: O.OrgContext, enabled: boolean) =>
    runT(c, async (t) => {
      const id = c.req.param("goalTriggerId") ?? "";
      const row = await t.store.setEnabled(c.var.actor.id, id, enabled);
      return c.json({ trigger: toTrigger(row, t.emailDomain) }, 200);
    });

  return O.orgFactory
    .createApp()
    .get(T, r.list("listGoalTriggers", triggersPage), (c) =>
      !triggers
        ? O.page(c, "triggers", [])
        : runT(c, async (t) => {
            const list = await t.store.list(
              c.var.actor.id,
              c.req.param("goalId"),
            );
            return O.page(
              c,
              "triggers",
              list.map((x) => toTrigger(x, t.emailDomain)),
            );
          }),
    )
    .post(
      T,
      r(
        "createGoalTrigger",
        201,
        triggerReq,
        triggerWrap.extend({ secret: z.string().nullable() }),
      ),
      (c) =>
        runT(c, async (t) => {
          const body = await O.readJsonObject(c);
          if (!body || !("config" in body))
            return O.badRequest(c, "Supply a trigger config.");
          const goalId = c.req.param("goalId");
          const secret =
            typeof body.secret === "string" && body.secret
              ? body.secret
              : undefined;
          const created = await t.store.create(c.var.actor.id, goalId, {
            config: body.config,
            secret,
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
      TI,
      r("updateGoalTrigger", z.object({ config: z.unknown() }), triggerWrap),
      (c) =>
        runT(c, async (t) => {
          const body = await O.readJsonObject(c);
          if (!body || !("config" in body))
            return O.badRequest(c, "Supply a trigger config.");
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
    .delete(TI, r("deleteGoalTrigger", 204), (c) =>
      runT(c, async (t) => {
        await t.store.remove(c.var.actor.id, c.req.param("goalTriggerId"));
        return c.body(null, 204);
      }),
    )
    .post(`${TI}/enable`, r("enableGoalTrigger", triggerWrap), (c) =>
      toggle(c, true),
    )
    .post(`${TI}/disable`, r("disableGoalTrigger", triggerWrap), (c) =>
      toggle(c, false),
    )
    .get(`${TI}/secret`, r("getGoalTriggerSecret", secretRes), (c) =>
      runT(c, async (t) => {
        const secret = await t.store.revealSecret(
          c.var.actor.id,
          c.req.param("goalTriggerId"),
        );
        return c.json({ secret: secret ?? null }, 200);
      }),
    )
    .post(
      `${TI}/replace-secret`,
      r(
        "replaceGoalTriggerSecret",
        z.object({ secret: S.so }),
        triggerWrap.extend({ secret: S.sn }),
      ),
      (c) =>
        runT(c, async (t) => {
          const body = await O.readJsonObject(c);
          const secret =
            typeof body?.secret === "string" ? body.secret : undefined;
          const res = await t.store.setSecret(
            c.var.actor.id,
            c.req.param("goalTriggerId"),
            secret,
          );
          return c.json(
            {
              trigger: toTrigger(res.trigger, t.emailDomain),
              secret: res.secret ?? null,
            },
            200,
          );
        }),
    )
    .get(G, r.list("listGithubEventSources", ghSourcesPage), (c) =>
      !bindings
        ? O.page(c, "githubEventSources", [])
        : runG(c, async (b) => {
            const rows = (await b.list(c.var.actor.id)).map(toGithubSource);
            return O.page(c, "githubEventSources", rows);
          }),
    )
    .post(
      G,
      r("createGithubEventSource", 201, ghSourceReq, ghSourceWrap),
      (c) =>
        runG(c, async (b) => {
          const body = await O.readJsonObject(c);
          if (
            typeof body?.repository !== "string" ||
            typeof body?.secret !== "string"
          )
            return O.badRequest(c, "Supply a repository and webhook secret.");
          const binding = await b.create(c.var.actor.id, {
            repository: body.repository,
            secret: body.secret,
          });
          return c.json({ githubEventSource: toGithubSource(binding) }, 201);
        }),
    )
    .delete(
      `${G}/:githubEventSourceId`,
      r("deleteGithubEventSource", 204),
      (c) =>
        runG(c, async (b) => {
          await b.remove(c.var.actor.id, c.req.param("githubEventSourceId"));
          return c.body(null, 204);
        }),
    );
}

export type GoalTriggersRoutes = ReturnType<typeof createGoalTriggersRoutes>;
