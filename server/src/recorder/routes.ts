import {
  connectCodeRequestSchema,
  type ExchangeResponse,
  exchangeRequestSchema,
  type LearningSpaceState,
  RECORDER_ACTIVITY_STALE_MS,
  RECORDER_SIGNED_OUT,
  type RecorderConnection,
  type RecorderConnectionsResponse,
  type RecorderMe,
  type RecorderUser,
  type RecordingsPage,
  recorderActivitySchema,
} from "@openbot/shared/recorder-api";
import { extensionIdFromOrigin } from "@openbot/shared/recorder-extension";
import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { DEPLOYMENT_INITIATOR } from "../audit/events";
import type { AuditStore } from "../audit/sink";
import type { AppVariables, AuthenticatedActor } from "../auth/guards";
import { reasonWithoutStatement } from "../db/query-failure";
import { recorderAudit, recorderConnected } from "./connected";
import type {
  RecorderConnectionStore,
  SealedOrganizationSession,
} from "./connections";
import { InvalidCursorError } from "./trajectory-bindings";
import type { RecorderVariables } from "./variables";

export type RecorderRouteDeps = {
  connections: RecorderConnectionStore;
  requireUser: MiddlewareHandler<{ Variables: AppVariables }>;
  requireRecorder: MiddlewareHandler<{ Variables: RecorderVariables }>;
  allowedExtensionIds: () => string[];
  /** Whether this person's recordings land in their own Learning space (made on first need). Never throws. */
  learningSpace: (actor: AuthenticatedActor) => Promise<LearningSpaceState>;
  /** A browser connected as this person: make their Learning space in the background. Never throws or waits. */
  onConnected?: (userId: string) => void;
  /** The person revoked one of their connections from OpenBot (Settings, Browsers): the browser holding it is told, where
   * OpenBot can reach it (their own OpenBot browser, browser/routes.ts). Awaited, briefly; never throws. */
  onRevoked?: (userId: string, connection: RecorderConnection) => Promise<void>;
  /** The name falls back to the email, never empty. */
  user: (userId: string) => Promise<RecorderUser | null>;
  /** The request's organization session cookie, sealed, with when that cookie expires. Null outside organization mode. */
  sealOrganizationSession: (
    cookieHeader: string | undefined,
  ) => Promise<SealedOrganizationSession | null>;
  /** A person's recordings, a page at a time. Throws an InvalidCursorError for a cursor that does not decode. Absent where
   * recordings are not kept. */
  recordings?: {
    list(userId: string, cursor: string | null): Promise<RecordingsPage>;
  };
  auditStore?: AuditStore;
};

const BODY_LIMIT_BYTES = 2 * 1024;

/** A cross-site form can only send these three content types, so requiring JSON stops one. */
const jsonOnly: MiddlewareHandler = async (context, next) => {
  if (!context.req.header("content-type")?.startsWith("application/json")) {
    return context.json({ error: "Send the request as JSON." }, 415);
  }
  await next();
};

const smallBody = bodyLimit({
  maxSize: BODY_LIMIT_BYTES,
  onError: (context) =>
    context.json({ error: "That request is too large." }, 413),
});

const fail = <S extends 400 | 401 | 403 | 404 | 429 | 500 | 503>(
  status: S,
  error: string,
) => ({ ok: false as const, status, error });

export function createRecorderOps(
  deps: Omit<RecorderRouteDeps, "requireUser" | "requireRecorder">,
) {
  const audit = recorderAudit(deps.auditStore);

  async function revokeWithRow(
    userId: string,
    connectionId: string,
    reason: "disconnected" | "revoked",
  ): Promise<boolean | "failed"> {
    try {
      return await deps.connections.revoke(userId, connectionId, reason);
    } catch (error) {
      console.error(
        JSON.stringify({
          type: "recorder-revoke-failed",
          reason,
          error: reasonWithoutStatement(error),
        }),
      );
      return "failed";
    }
  }

  return {
    async mintCode(
      userId: string,
      rawBody: unknown,
      cookieHeader: string | undefined,
    ) {
      const body = connectCodeRequestSchema.safeParse(rawBody);
      if (!body.success) return fail(400, "Choose how this browser connects.");
      const sealed = await deps.sealOrganizationSession(cookieHeader);
      const minted = await deps.connections.mintCode(
        userId,
        body.data.via,
        sealed,
      );
      if (!minted) {
        await audit({
          eventType: "recorder.connect_refused",
          targetType: "recorder_connection",
          actorUserId: userId,
          payload: { reason: "too_many_codes", via: body.data.via },
        });
        return fail(
          429,
          "Too many connection codes were asked for at once. Wait a few minutes and try again.",
        );
      }
      return { ok: true as const, data: minted };
    },

    async exchange(origin: string | undefined, rawBody: unknown) {
      const extensionId = extensionIdFromOrigin(
        origin,
        deps.allowedExtensionIds(),
      );
      if (!extensionId) {
        await audit({
          eventType: "recorder.connect_refused",
          targetType: "recorder_connection",
          initiator: DEPLOYMENT_INITIATOR,
          payload: { reason: "origin", origin: origin ?? null },
        });
        return fail(
          403,
          "Only the Supabots Recorder extension can finish connecting.",
        );
      }
      const body = exchangeRequestSchema.safeParse(rawBody);
      if (!body.success)
        return fail(400, "The connection request was not complete.");
      let made: Awaited<ReturnType<RecorderConnectionStore["exchange"]>>;
      try {
        made = await deps.connections.exchange({ ...body.data, extensionId });
      } catch (error) {
        console.error(
          JSON.stringify({
            type: "recorder-connect-failed",
            error: reasonWithoutStatement(error),
          }),
        );
        return fail(500, "This browser could not be connected. Try again.");
      }
      if (!made) {
        await audit({
          eventType: "recorder.connect_refused",
          targetType: "recorder_connection",
          initiator: DEPLOYMENT_INITIATOR,
          payload: {
            reason: "code",
            extensionId,
            installId: body.data.installId,
          },
        });
        return fail(
          400,
          "This connection code has expired or was already used. Choose Connect this browser in Supabots again.",
        );
      }
      recorderConnected({ userId: made.userId, onConnected: deps.onConnected });
      const user = await deps.user(made.userId);
      if (!user) return fail(500, "This person could not be found. Try again.");
      const answer: ExchangeResponse = {
        token: made.token,
        connection: made.connection,
        user,
      };
      return { ok: true as const, data: answer };
    },

    async listConnections(
      userId: string,
    ): Promise<RecorderConnectionsResponse> {
      const now = Date.now();
      return {
        connections: (await deps.connections.reporting(userId)).map(
          ({ activity, activityAt, ...connection }) => ({
            ...connection,
            recording:
              activity !== null &&
              activity.phase !== "idle" &&
              activityAt !== null &&
              now - activityAt.getTime() <= RECORDER_ACTIVITY_STALE_MS,
          }),
        ),
        extensionIds: deps.allowedExtensionIds(),
      };
    },

    async listRecordings(userId: string, cursor: string | null) {
      if (!deps.recordings)
        return fail(503, "Recordings are not available here.");
      try {
        return {
          ok: true as const,
          data: await deps.recordings.list(userId, cursor),
        };
      } catch (error) {
        if (error instanceof InvalidCursorError)
          return fail(
            400,
            "That page of recordings doesn't exist. Go back to the first page.",
          );
        throw error;
      }
    },

    async disconnectCurrent(userId: string, connectionId: string | undefined) {
      if (!connectionId) return fail(404, "This browser is not connected.");
      const revoked = await revokeWithRow(userId, connectionId, "disconnected");
      if (revoked === "failed")
        return fail(500, "This browser could not be disconnected. Try again.");
      return revoked
        ? { ok: true as const }
        : fail(404, "This browser is not connected.");
    },

    async revokeConnection(userId: string, connectionId: string) {
      const revoking = (await deps.connections.list(userId)).find(
        (c) => c.id === connectionId,
      );
      if (!revoking) return fail(404, "That connection was not found.");
      const revoked = await revokeWithRow(userId, connectionId, "revoked");
      if (revoked === "failed")
        return fail(500, "That browser could not be disconnected. Try again.");
      if (!revoked) return fail(404, "That connection was not found.");
      await deps.onRevoked?.(userId, revoking);
      return { ok: true as const };
    },

    async me(
      actor: AuthenticatedActor,
      connectionId: string | undefined,
    ): Promise<RecorderMe> {
      const user = (await deps.user(actor.id)) ?? {
        id: actor.id,
        email: actor.email,
        name: actor.name?.trim() || actor.email,
      };
      return { user, connectionId: connectionId ?? "" };
    },

    async reportActivity(
      userId: string,
      connectionId: string | undefined,
      rawBody: unknown,
    ) {
      const body = recorderActivitySchema.safeParse(rawBody);
      if (!body.success)
        return fail(
          400,
          "That report of what is being recorded was not complete.",
        );
      if (
        !connectionId ||
        !(await deps.connections.reportActivity(
          userId,
          connectionId,
          body.data,
        ))
      ) {
        return {
          ...fail(
            401,
            "This browser is no longer connected to Supabots. Connect it again.",
          ),
          code: RECORDER_SIGNED_OUT,
          reason: "revoked" as const,
        };
      }
      return { ok: true as const };
    },
  };
}

export function createRecorderRoutes(deps: RecorderRouteDeps) {
  const routes = new Hono<{ Variables: RecorderVariables }>();
  const ops = createRecorderOps(deps);

  routes.post(
    "/connect-codes",
    deps.requireUser,
    jsonOnly,
    smallBody,
    async (c) => {
      const res = await ops.mintCode(
        c.var.actor.id,
        await c.req.json().catch(() => null),
        c.req.header("cookie"),
      );
      return res.ok
        ? c.json(res.data, 201)
        : c.json({ error: res.error }, res.status);
    },
  );
  routes.post("/connections", jsonOnly, smallBody, async (c) => {
    const res = await ops.exchange(
      c.req.header("origin"),
      await c.req.json().catch(() => null),
    );
    return res.ok
      ? c.json(res.data, 201)
      : c.json({ error: res.error }, res.status);
  });
  routes.get("/connections", deps.requireUser, async (c) =>
    c.json(await ops.listConnections(c.var.actor.id)),
  );
  routes.get("/recordings", deps.requireUser, async (c) => {
    const res = await ops.listRecordings(
      c.var.actor.id,
      c.req.query("cursor") ?? null,
    );
    return res.ok ? c.json(res.data) : c.json({ error: res.error }, res.status);
  });
  routes.delete("/connections/current", deps.requireRecorder, async (c) => {
    const res = await ops.disconnectCurrent(
      c.var.actor.id,
      c.var.recorderConnectionId,
    );
    return res.ok
      ? c.body(null, 204)
      : c.json({ error: res.error }, res.status);
  });
  routes.delete("/connections/:id", deps.requireUser, async (c) => {
    const res = await ops.revokeConnection(c.var.actor.id, c.req.param("id"));
    return res.ok
      ? c.body(null, 204)
      : c.json({ error: res.error }, res.status);
  });
  routes.get("/me", deps.requireRecorder, async (c) =>
    c.json(await ops.me(c.var.actor, c.var.recorderConnectionId)),
  );
  routes.get("/learning", deps.requireRecorder, async (c) =>
    c.json({ learning: await deps.learningSpace(c.var.actor) }),
  );
  routes.post(
    "/activity",
    deps.requireRecorder,
    jsonOnly,
    smallBody,
    async (c) => {
      const res = await ops.reportActivity(
        c.var.actor.id,
        c.var.recorderConnectionId,
        await c.req.json().catch(() => null),
      );
      return res.ok
        ? c.body(null, 204)
        : c.json(
            {
              error: res.error,
              ...("code" in res ? { code: res.code, reason: res.reason } : {}),
            },
            res.status,
          );
    },
  );
  return routes;
}
