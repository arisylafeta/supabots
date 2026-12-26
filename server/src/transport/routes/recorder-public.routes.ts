import type { Context } from "hono";
import { createFactory } from "hono/factory";
import type { AuditStore } from "../../audit/sink";
import { createRequireRecorder } from "../../recorder/guard";
import { createRecorderOps } from "../../recorder/routes";
import type { RecorderVariables } from "../../recorder/variables";
import type { RecorderExtensionDeps } from "../../recorder/wiring";
import { describeRoute } from "../openapi";
import * as O from "../org";

type RecorderEnv = { Variables: RecorderVariables };
const recorderFactory = createFactory<RecorderEnv>();
const recOp = (operationId: string, summary: string, responseStatus?: number) =>
  describeRoute<RecorderEnv>({
    operationId,
    summary,
    tag: "Recorder",
    requiresAuth: false,
    ...(responseStatus ? { responseStatus } : {}),
  });

export interface RecorderPublicRouteDeps {
  auditStore?: AuditStore;
  coworker?: { recorder?: RecorderExtensionDeps };
}

/** Public org-scoped Recorder extension endpoints authenticated by connect code or token (5 routes). */
export function createRecorderPublicRoutes(deps: RecorderPublicRouteDeps) {
  const recorder = deps.coworker?.recorder;
  const ops = recorder
    ? createRecorderOps({ ...recorder, auditStore: deps.auditStore })
    : null;
  const requireRecorder = recorder
    ? createRequireRecorder(recorder.resolve, recorder.onRefused)
    : null;
  const noRecorder = (c: Parameters<typeof O.problem>[0]) =>
    O.notAvailable(
      c,
      "This Supabots does not accept the Recorder.",
      "recorder_not_configured",
      503,
    );

  async function readSmallJson(
    c: Parameters<typeof O.problem>[0],
  ): Promise<{ ok: true; data: unknown } | { ok: false; response: Response }> {
    if (!c.req.header("content-type")?.startsWith("application/json")) {
      return {
        ok: false,
        response: O.problem(c, 415, "Send the request as JSON."),
      };
    }
    const text = await c.req.text();
    if (new TextEncoder().encode(text).byteLength > 2 * 1024) {
      return {
        ok: false,
        response: O.problem(c, 413, "That request is too large."),
      };
    }
    try {
      return { ok: true, data: JSON.parse(text) };
    } catch {
      return { ok: true, data: null };
    }
  }

  async function withRecorder<R>(
    c: Context<RecorderEnv>,
    fn: (
      rec: RecorderExtensionDeps,
      recOps: NonNullable<typeof ops>,
    ) => Promise<R>,
  ) {
    if (!recorder || !ops || !requireRecorder) return noRecorder(c);
    let passed = false;
    const res = await requireRecorder(c, async () => {
      passed = true;
    });
    if (!passed) {
      return res instanceof Response
        ? O.toProblemResponse(c, res)
        : O.problem(c, 401, "Recorder authentication required.");
    }
    return fn(recorder, ops);
  }

  return recorderFactory
    .createApp()
    .post(
      "/recorder-connections",
      recOp(
        "exchangeRecorderConnectCode",
        "Exchange a connect code for a Recorder token",
        201,
      ),
      async (c) => {
        if (!ops) return noRecorder(c);
        const raw = await readSmallJson(c);
        if (!raw.ok) return raw.response;
        const res = await ops.exchange(c.req.header("origin"), raw.data);
        return res.ok
          ? c.json(res.data, 201)
          : O.problem(c, res.status, res.error);
      },
    )
    .delete(
      "/recorder-connections/current",
      recOp(
        "deleteCurrentRecorderConnection",
        "Disconnect current Recorder extension",
        204,
      ),
      (c) =>
        withRecorder(c, async (_rec, recOps) => {
          const res = await recOps.disconnectCurrent(
            c.var.actor.id,
            c.var.recorderConnectionId,
          );
          return res.ok
            ? c.body(null, 204)
            : O.problem(c, res.status, res.error);
        }),
    )
    .get(
      "/recorder/me",
      recOp("getRecorderIdentity", "Read Recorder identity"),
      (c) =>
        withRecorder(c, async (_rec, recOps) =>
          c.json(await recOps.me(c.var.actor, c.var.recorderConnectionId), 200),
        ),
    )
    .get(
      "/recorder/learning",
      recOp("getRecorderLearning", "Read Recorder learning state"),
      (c) =>
        withRecorder(c, async (rec) =>
          c.json({ learning: await rec.learningSpace(c.var.actor) }, 200),
        ),
    )
    .post(
      "/recorder/activity",
      recOp(
        "reportRecorderActivity",
        "Report Recorder heartbeat activity",
        204,
      ),
      (c) =>
        withRecorder(c, async (_rec, recOps) => {
          const raw = await readSmallJson(c);
          if (!raw.ok) return raw.response;
          const res = await recOps.reportActivity(
            c.var.actor.id,
            c.var.recorderConnectionId,
            raw.data,
          );
          return res.ok
            ? c.body(null, 204)
            : O.problem(
                c,
                res.status,
                res.error,
                "code" in res
                  ? { code: res.code, extra: { reason: res.reason } }
                  : {},
              );
        }),
    );
}

export type RecorderPublicRoutes = ReturnType<
  typeof createRecorderPublicRoutes
>;
