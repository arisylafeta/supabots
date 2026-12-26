import type { MiddlewareHandler } from "hono";
import { Hono } from "hono";
import { sameToken } from "../agents/callback-token";
import type { BotAccessCheck } from "../agents/profile-policy";
import { type AuditStore, recordAuditEvent } from "../audit/sink";
import type { AppVariables } from "../auth/guards";
import { type HostAccessBroker, HostAccessRefusedError } from "./broker";
import {
  asHostAccessDesktopResult,
  HOST_ACCESS_DESKTOP_LEASE_MS,
  type HostAccessRouteStatus,
} from "./schema";

/**
 * Said when a folder is asked for and no desktop can answer. Refused at once: queued, the request
 * waited for the operation's two minutes and then failed with the broker's expiry message.
 */
export const NO_DESKTOP_HOST =
  "Only Supabots Desktop can open folders on this computer. This Supabots isn't running in it.";
export const DESKTOP_HOST_OFFLINE =
  "The desktop app is offline. Open it, then choose the folder again.";

function bearerToken(request: Request): string | null {
  const value = request.headers.get("authorization") ?? "";
  const [scheme, token] = value.split(/\s+/, 2);
  return scheme?.toLowerCase() === "bearer" && token ? token : null;
}

function desktopAuthorized(request: Request, token: string) {
  const given = bearerToken(request);
  return !!given && given.length === token.length && sameToken(given, token);
}

/**
 * A person giving a Bot a folder, taking one away, or stopping folder access, on the trail with the
 * Bot (`bot`, which Activity's Bot column and its Bot filter read) and the folder by the name the
 * Computer page shows it under. Never the folder's path, which the desktop keeps to itself.
 */
async function audit(
  auditStore: AuditStore | undefined,
  input: {
    actorUserId: string;
    targetId?: string;
    change: string;
    bot?: string;
    folder?: string;
    folders?: string[];
  },
) {
  if (!auditStore) return;
  const { actorUserId, targetId, ...payload } = input;
  await recordAuditEvent(auditStore, {
    eventType: "configuration.changed",
    targetType: "host_access",
    ...(targetId ? { targetId } : {}),
    actorUserId,
    payload,
  });
}

const fail = <S extends 400 | 404 | 409 | 500>(status: S, error: string) => ({
  ok: false as const,
  status,
  error,
});

export function createHostAccessOps(options: {
  broker: HostAccessBroker;
  desktopToken?: string;
  canUseBot: BotAccessCheck;
  auditStore?: AuditStore;
  botName?: (
    botId: string,
    actor: AppVariables["actor"],
  ) => Promise<string | null>;
}) {
  const { broker, canUseBot, auditStore } = options;
  return {
    status: (userId: string): HostAccessRouteStatus => ({
      ...broker.statusFor(userId),
      desktop: !!options.desktopToken,
    }),
    async grant(
      actor: AppVariables["actor"],
      body: Record<string, unknown> | null,
    ) {
      const botId = typeof body?.botId === "string" ? body.botId.trim() : "";
      if (!botId) return fail(400, "botId is required.");
      if (!(await canUseBot(actor, botId)))
        return fail(404, "That Bot is not available to you.");
      if (!options.desktopToken) return fail(409, NO_DESKTOP_HOST);
      if (!broker.statusFor(actor.id).connected)
        return fail(409, DESKTOP_HOST_OFFLINE);
      try {
        const grant = await broker.requestFolderGrant({
          botId,
          botName: (await options.botName?.(botId, actor)) ?? botId,
          actorId: actor.id,
        });
        await audit(auditStore, {
          actorUserId: actor.id,
          targetId: grant.id,
          change: "host_folder_granted",
          bot: botId,
          folder: grant.displayName,
        });
        return { ok: true as const, grant };
      } catch (error) {
        return fail(
          error instanceof HostAccessRefusedError ? 409 : 500,
          error instanceof Error
            ? error.message
            : "The folder was not granted.",
        );
      }
    },
    async revoke(actor: AppVariables["actor"], id: string) {
      if (!id.trim()) return fail(400, "A grant id is required.");
      try {
        const grant = broker.revokeGrant(id, actor.id);
        await audit(auditStore, {
          actorUserId: actor.id,
          targetId: id,
          change: "host_folder_revoked",
          bot: grant.botId,
          folder: grant.displayName,
        });
        return { ok: true as const };
      } catch (error) {
        return fail(
          404,
          error instanceof Error
            ? error.message
            : "The folder grant could not be revoked.",
        );
      }
    },
    async stop(actor: AppVariables["actor"]) {
      const open = broker
        .statusFor(actor.id)
        .grants.filter((grant) => !grant.revoked);
      broker.stop(actor.id);
      const bots = new Set(open.map((grant) => grant.botId));
      await audit(auditStore, {
        actorUserId: actor.id,
        change: "host_access_stopped",
        ...(bots.size === 1 ? { bot: [...bots][0] } : {}),
        folders: open.map((grant) => grant.displayName),
      });
    },
  };
}

export function createHostAccessRoutes(options: {
  broker: HostAccessBroker;
  desktopToken?: string;
  requireUser: MiddlewareHandler<{ Variables: AppVariables }>;
  canUseBot: BotAccessCheck;
  auditStore?: AuditStore;
  botName?: (
    botId: string,
    actor: AppVariables["actor"],
  ) => Promise<string | null>;
}) {
  const routes = new Hono<{ Variables: AppVariables }>();
  const { broker, requireUser } = options;
  const ops = createHostAccessOps(options);

  const requireDesktop: MiddlewareHandler = async (context, next) => {
    const token = options.desktopToken;
    if (!token)
      return context.json(
        { error: "Desktop host access is not configured." },
        503,
      );
    if (!desktopAuthorized(context.req.raw, token)) {
      return context.json(
        { error: "Desktop host access authentication failed." },
        401,
      );
    }
    await next();
  };

  routes.get("/desktop/next", requireDesktop, (context) =>
    context.json(
      broker.nextDesktopOperation() ?? {
        operations: [],
        leaseMs: HOST_ACCESS_DESKTOP_LEASE_MS,
      },
    ),
  );
  routes.post("/desktop/result", requireDesktop, async (context) => {
    const parsed = asHostAccessDesktopResult(
      await context.req.json().catch(() => null),
    );
    if (!parsed)
      return context.json(
        { error: "Send a valid desktop operation result." },
        400,
      );
    broker.resolveDesktopOperation(parsed);
    return context.json({ ok: true });
  });
  routes.get("/", requireUser, (context) =>
    context.json(ops.status(context.var.actor.id)),
  );
  routes.post("/grants", requireUser, async (context) => {
    const res = await ops.grant(
      context.var.actor,
      (await context.req.json().catch(() => null)) as Record<
        string,
        unknown
      > | null,
    );
    return res.ok
      ? context.json({ grant: res.grant })
      : context.json({ error: res.error }, res.status);
  });
  routes.delete("/grants/:id", requireUser, async (context) => {
    const res = await ops.revoke(context.var.actor, context.req.param("id"));
    return res.ok
      ? context.json({ ok: true })
      : context.json({ error: res.error }, res.status);
  });
  routes.post("/stop", requireUser, async (context) => {
    await ops.stop(context.var.actor);
    return context.json({ ok: true });
  });

  return routes;
}
