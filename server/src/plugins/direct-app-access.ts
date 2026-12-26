import type { Context } from "hono";
import type { AppVariables } from "../auth/guards";
import type { OwnerGrants } from "./app-access";
import {
  buildPluginContext,
  type DirectOutcome,
  type DirectPluginDeps,
} from "./direct-context";
import {
  approveOwnersSharedUse,
  ownerAppsAllowed,
  ownerGrantRefusal,
  withdrawOwnersSharedUse,
} from "./owner-grants";
import {
  createAppAccessRouteHelpers,
  MAX_NAME,
  MAX_PENDING_REQUESTS,
} from "./route-groups/app-access-helpers";

export function createDirectAppAccessService(deps: DirectPluginDeps) {
  const ctx = buildPluginContext(deps);
  const { store, canUseBot, shared, actorEmail } = ctx;
  const accessHelpers = createAppAccessRouteHelpers(ctx);

  const inspectFor = async (
    actor: AppVariables["actor"],
    botId: string,
    app: string,
  ) =>
    app.length > MAX_NAME
      ? null
      : store.inspectApp({
          app,
          agentId: botId,
          userId: actor.id,
          composioConfigured: accessHelpers.composioConfigured,
          directory: accessHelpers.directory,
          sharedAudience: accessHelpers.sharedAudience,
          ownerGrantsAllowed: await ownerAppsAllowed(actor.id),
        });

  const missingOrResolved = async (
    context: Context<{ Variables: AppVariables }>,
    id: string,
    ownOnly = false,
  ) => {
    const existing = await store.appAccessRequest(id);
    const hit = ownOnly
      ? existing?.requestedBy === context.var.actor.id
      : Boolean(existing);
    return accessHelpers.refused(context, {
      app: hit ? (existing?.appKey ?? "") : "",
      request: id,
      reason: hit ? "already_resolved" : "no_such_request",
      error: hit
        ? "That request has already been answered."
        : "There is no such request.",
      status: hit ? 409 : 404,
    });
  };

  const recordClosed = (
    eventType: "app_access.cancelled" | "app_access.dismissed",
    actorUserId: string,
    req: { id: string; appKey: string; agentId: string | null; kind: string },
    extra?: Record<string, unknown>,
  ) =>
    store.recordAppAccessEvent({
      eventType,
      targetId: req.appKey,
      actorUserId,
      payload: {
        request: req.id,
        app: req.appKey,
        bot: req.agentId,
        kind: req.kind,
        ...extra,
      },
    });

  async function listBotApps(actor: AppVariables["actor"], botId: string) {
    if (!(await canUseBot(actor, botId)))
      return {
        ok: false as const,
        status: 404 as const,
        error: "There is no such Bot.",
      };
    const apps = await store.appAccessForBot({
      userId: actor.id,
      agentId: botId,
      composioConfigured: accessHelpers.composioConfigured,
      directory: accessHelpers.directory,
      sharedAudience: accessHelpers.sharedAudience,
      ownerGrantsAllowed: await ownerAppsAllowed(actor.id),
    });
    return { ok: true as const, data: { apps } };
  }

  async function getBotApp(
    actor: AppVariables["actor"],
    botId: string,
    app: string,
  ) {
    if (!(await canUseBot(actor, botId)))
      return {
        ok: false as const,
        status: 404 as const,
        error: "There is no such Bot.",
      };
    const inspected = await inspectFor(actor, botId, app);
    return inspected
      ? { ok: true as const, data: { app: inspected.access } }
      : {
          ok: false as const,
          status: 404 as const,
          error: `Supabots has no app called ${app}.`,
        };
  }

  async function listGiveableApps(actor: AppVariables["actor"]) {
    if (!(await ownerAppsAllowed(actor.id))) return [];
    return store.giveableApps({
      userId: actor.id,
      composioConfigured: accessHelpers.composioConfigured,
    });
  }

  async function setOwnerGrants(
    actor: AppVariables["actor"],
    serverId: string,
    value: unknown,
  ): Promise<DirectOutcome<{ ok: true }>> {
    if (actor.role !== "admin") {
      return {
        ok: false,
        status: 403,
        error: "Only an admin can change owner grants.",
        code: "admin_only",
      };
    }
    if (value !== null && value !== "any" && value !== "admin") {
      return {
        ok: false,
        status: 400,
        error: "Choose any, admin, or null for the default.",
      };
    }
    const changed = await store.setOwnerGrants({
      serverId,
      ownerGrants: value as OwnerGrants | null,
      by: actorEmail({ var: { actor } }),
    });
    if (!changed)
      return { ok: false, status: 404, error: "That app hasn't been added." };
    if (value !== "any" && shared) {
      await withdrawOwnersSharedUse(store, shared.use, {
        serverId,
        actorId: actor.id,
        why: "owner_grants_changed",
      });
    }
    return { ok: true, data: { ok: true } };
  }

  async function giveApp(
    context: Context<{ Variables: AppVariables }>,
    botId: string,
    app: string,
  ): Promise<Response | { granted: string[] }> {
    const actor = context.var.actor;
    if (!(await canUseBot(actor, botId)))
      return context.json({ error: "There is no such Bot." }, 404);
    const inspected = await inspectFor(actor, botId, app);
    if (!inspected)
      return context.json({ error: `Supabots has no app called ${app}.` }, 404);
    const { access } = inspected;
    const refusal = await ownerGrantRefusal(store, actor.id, botId, inspected);
    if (refusal) {
      return accessHelpers.refused(context, {
        app: access.key,
        bot: botId,
        reason: "owner_grant_refused",
        error: refusal,
        status: 403,
      });
    }
    const serverId = inspected.answeringId ?? "";
    const approveShared = async () => {
      if (shared)
        await approveOwnersSharedUse(store, shared.use, {
          botId,
          serverId,
          ownerId: actor.id,
        });
    };
    if (access.granted) {
      if (access.givenByOwner) await approveShared();
      return { granted: [] };
    }
    let tools = await store.appTools(serverId);
    if (
      tools.length === 0 &&
      !access.needsConnect &&
      typeof store.refreshTools === "function"
    ) {
      try {
        await store.refreshTools(serverId, actor.id);
        tools = await store.appTools(serverId);
      } catch {}
    }
    if (tools.length === 0) {
      return accessHelpers.refused(context, {
        app: access.key,
        bot: botId,
        reason: "no_tools",
        error: `${access.displayName} has nothing to give yet. Ask an admin to refresh it.`,
        status: 409,
      });
    }
    const refs = tools.map((tool) => tool.ref);
    for (const ref of refs)
      await store.grant("mcp", ref, botId, actorEmail(context), "owner");
    await store.recordAppAccessEvent({
      eventType: "app_access.owner_granted",
      targetId: access.key,
      actorUserId: actor.id,
      payload: { app: access.key, bot: botId, refs },
    });
    await approveShared();
    return { granted: refs };
  }

  async function takeBackApp(
    context: Context<{ Variables: AppVariables }>,
    botId: string,
    app: string,
  ): Promise<Response | { revoked: string[] }> {
    const actor = context.var.actor;
    if (!(await canUseBot(actor, botId)))
      return context.json({ error: "There is no such Bot." }, 404);
    const inspected = await inspectFor(actor, botId, app);
    if (!inspected)
      return context.json({ error: `Supabots has no app called ${app}.` }, 404);
    if ((await store.agentOwner(botId)) !== actor.id) {
      return accessHelpers.refused(context, {
        app: inspected.access.key,
        bot: botId,
        reason: "owner_revoke_refused",
        error: "You can only change apps on Bots you own.",
        status: 403,
      });
    }
    const ids = [
      ...new Set([
        inspected.access.key,
        ...inspected.rowIds,
        ...(inspected.answeringId ? [inspected.answeringId] : []),
      ]),
    ];
    const refs = await store.revokeOwnerGrants(ids, botId, actorEmail(context));
    if (refs.length > 0) {
      await store.recordAppAccessEvent({
        eventType: "app_access.owner_revoked",
        targetId: inspected.access.key,
        actorUserId: actor.id,
        payload: { app: inspected.access.key, bot: botId, refs },
      });
    }
    if (shared && inspected.answeringId) {
      await withdrawOwnersSharedUse(store, shared.use, {
        serverId: inspected.answeringId,
        botId,
        actorId: actor.id,
        why: "owner_took_back",
      });
    }
    return { revoked: refs };
  }

  async function createAccessRequest(
    context: Context<{ Variables: AppVariables }>,
    botId: unknown,
    app: unknown,
  ): Promise<Response> {
    const asked = await accessHelpers.requestable(context, botId, app);
    if (asked instanceof Response) return asked;
    const { agentId, access, requestKind } = asked;
    if (
      !access.request &&
      (await store.countPendingAppAccessRequests(context.var.actor.id)) >=
        MAX_PENDING_REQUESTS
    ) {
      return accessHelpers.refused(context, {
        app: access.key,
        bot: agentId,
        reason: "too_many_pending",
        kind: requestKind,
        error: `You already have ${MAX_PENDING_REQUESTS} requests waiting for an admin. Withdraw one, or wait for an answer, then ask again.`,
        status: 429,
      });
    }
    const filed = await store.fileAppAccessRequest({
      requestedBy: context.var.actor.id,
      agentId,
      appKey: access.key,
      appTitle: access.displayName,
      kind: requestKind,
    });
    return context.json(filed, filed.created ? 201 : 200);
  }

  async function approveBotAppDirect(
    context: Context<{ Variables: AppVariables }>,
    botId: string,
    app: string,
  ): Promise<Response> {
    const asked = await accessHelpers.requestable(context, botId, app);
    if (asked instanceof Response) return asked;
    const { agentId, access, requestKind } = asked;
    const by = context.var.actor.id;
    const filed = await store.fileAppAccessRequest({
      requestedBy: by,
      agentId,
      appKey: access.key,
      appTitle: access.displayName,
      kind: requestKind,
    });
    const claimed = await store.claimAppAccessRequest({
      id: filed.request.id,
      by,
    });
    if (!claimed) {
      return accessHelpers.refused(context, {
        app: access.key,
        request: filed.request.id,
        bot: agentId,
        kind: requestKind,
        reason: "already_resolved",
        error: "That request has already been answered.",
        status: 409,
      });
    }
    const done = { carriedOut: false };
    try {
      return await accessHelpers.carryOut(
        context,
        claimed,
        undefined,
        done,
        true,
      );
    } finally {
      if (!done.carriedOut) {
        await store.releaseAppAccessRequest({ id: claimed.id, by });
        const withdrawn = filed.created
          ? await store.closeAppAccessRequest({
              id: claimed.id,
              status: "cancelled",
              by,
              requestedBy: by,
            })
          : null;
        if (withdrawn)
          await recordClosed("app_access.cancelled", by, withdrawn, {
            direct: true,
          });
      }
    }
  }

  async function listAccessRequests(
    actor: AppVariables["actor"],
    appId?: string,
  ) {
    const list =
      actor.role === "admin"
        ? await store.pendingAppAccessRequests({})
        : await store.pendingAppAccessRequests({ requestedBy: actor.id });
    return appId ? list.filter((r) => r.appKey === appId) : list;
  }

  async function cancelAccessRequest(
    context: Context<{ Variables: AppVariables }>,
    id: string,
  ) {
    const actor = context.var.actor;
    const closed = await store.closeAppAccessRequest({
      id,
      status: "cancelled",
      by: actor.id,
      requestedBy: actor.id,
    });
    if (!closed) return missingOrResolved(context, id, true);
    await recordClosed("app_access.cancelled", actor.id, closed);
    return { request: closed };
  }

  async function approveAccessRequest(
    context: Context<{ Variables: AppVariables }>,
    id: string,
    actions: unknown,
  ): Promise<Response> {
    if (
      actions !== undefined &&
      (!Array.isArray(actions) || actions.some((r) => typeof r !== "string"))
    )
      return context.json({ error: "Tools must be a list of refs." }, 400);
    const chosen = actions as string[] | undefined;
    const claimed = await store.claimAppAccessRequest({
      id,
      by: context.var.actor.id,
    });
    if (!claimed) return missingOrResolved(context, id);
    const done = { carriedOut: false };
    try {
      return await accessHelpers.carryOut(context, claimed, chosen, done);
    } finally {
      if (!done.carriedOut)
        await store.releaseAppAccessRequest({ id, by: context.var.actor.id });
    }
  }

  async function dismissAccessRequest(
    context: Context<{ Variables: AppVariables }>,
    id: string,
  ) {
    const actor = context.var.actor;
    const closed = await store.closeAppAccessRequest({
      id,
      status: "dismissed",
      by: actor.id,
    });
    if (!closed) return missingOrResolved(context, id);
    await recordClosed("app_access.dismissed", actor.id, closed);
    return { request: closed };
  }

  return {
    listBotApps,
    getBotApp,
    listGiveableApps,
    setOwnerGrants,
    giveApp,
    takeBackApp,
    createAccessRequest,
    approveBotAppDirect,
    listAccessRequests,
    cancelAccessRequest,
    approveAccessRequest,
    dismissAccessRequest,
  };
}
