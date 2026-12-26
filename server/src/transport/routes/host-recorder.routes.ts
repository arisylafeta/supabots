import { z } from "zod";
import type { AgentProfileStore } from "../../agents/profile-store";
import type { AuditStore } from "../../audit/sink";
import {
  type BrowserRouteDeps,
  browserConnectionRevoked,
} from "../../browser/routes";
import type { HostAccessBroker } from "../../host-access/broker";
import { createHostAccessOps } from "../../host-access/routes";
import { createRecorderOps } from "../../recorder/routes";
import type { RecorderExtensionDeps } from "../../recorder/wiring";
import * as O from "../org";

const r1 = O.tagOp("Host access");
const r2 = O.tagOp("Recorder");

export interface HostRecorderRouteDeps {
  hostAccessBroker?: HostAccessBroker;
  desktopHostToken?: string;
  agentProfileStore?: AgentProfileStore;
  auditStore?: AuditStore;
  coworker?: {
    recorder?: RecorderExtensionDeps;
    browser?: Omit<BrowserRouteDeps, "requireUser" | "auditStore">;
  };
}

/** Org-scoped Host Access & Session Recorder routes (8 chained routes). */
export function createHostRecorderRoutes(deps: HostRecorderRouteDeps) {
  const {
    hostAccessBroker: broker,
    desktopHostToken,
    agentProfileStore,
    auditStore,
  } = deps;
  const recorder = deps.coworker?.recorder;
  const onRevoked = deps.coworker?.browser
    ? browserConnectionRevoked(deps.coworker.browser)
    : undefined;
  const recOps = recorder
    ? createRecorderOps({ ...recorder, onRevoked, auditStore })
    : null;
  const noHost = (c: Parameters<typeof O.unavail>[0]) =>
    O.unavail(
      c,
      "Local computer access needs Supabots Desktop.",
      "host_access_not_configured",
    );
  const noRecorder = (c: Parameters<typeof O.unavail>[0]) =>
    O.unavail(
      c,
      "This Supabots does not accept the Recorder.",
      "recorder_not_configured",
    );
  const hostOps = broker
    ? createHostAccessOps({
        broker,
        desktopToken: desktopHostToken,
        canUseBot: async (actor, botId) =>
          agentProfileStore
            ? (await agentProfileStore.get(actor, botId)) !== null
            : true,
        auditStore,
        botName: async (botId, actor) =>
          (await agentProfileStore?.get(actor, botId))?.name ?? null,
      })
    : null;
  const replyRes = <
    T extends
      | { readonly ok: true }
      | {
          readonly ok: false;
          readonly status: O.ProblemStatusCode;
          readonly error: string;
        },
    R extends Response,
  >(
    c: Parameters<typeof O.problem>[0],
    res: T,
    ok: (r: Extract<T, { readonly ok: true }>) => R,
  ) =>
    res.ok
      ? ok(res as Extract<T, { readonly ok: true }>)
      : O.problem(c, res.status, res.error);

  return O.orgFactory
    .createApp()
    .get(
      "/people/:personId/host-access",
      r1("getHostAccess"),
      O.selfOnlyMw,
      (c) =>
        c.json(
          hostOps
            ? hostOps.status(c.var.actor.id)
            : { connected: false, desktop: false, grants: [], pending: [] },
          200,
        ),
    )
    .post(
      "/people/:personId/host-access/grants",
      r1("createHostAccessGrant", 201),
      O.selfOnlyMw,
      async (c) =>
        hostOps
          ? replyRes(
              c,
              await hostOps.grant(c.var.actor, await O.readJsonObject(c)),
              (r) => c.json(r.grant, 201),
            )
          : noHost(c),
    )
    .delete(
      "/people/:personId/host-access/grants/:hostAccessGrantId",
      r1("deleteHostAccessGrant", 204),
      O.selfOnlyMw,
      async (c) =>
        hostOps
          ? replyRes(
              c,
              await hostOps.revoke(
                c.var.actor,
                c.req.param("hostAccessGrantId"),
              ),
              () => c.body(null, 204),
            )
          : noHost(c),
    )
    .post(
      "/people/:personId/host-access/stop",
      r1("stopHostAccess", 204),
      O.selfOnlyMw,
      async (c) => {
        if (!hostOps) return noHost(c);
        await hostOps.stop(c.var.actor);
        return c.body(null, 204);
      },
    )
    .post(
      "/people/:personId/recorder-connect-codes",
      r2("createRecorderConnectCode", 201),
      O.selfOnlyMw,
      async (c) => {
        if (!recOps) return noRecorder(c);
        const text = await c.req.text();
        if (new TextEncoder().encode(text).byteLength > 2 * 1024)
          return O.problem(c, 413, "That request is too large.");
        let raw: unknown = null;
        try {
          raw = text ? JSON.parse(text) : {};
        } catch {}
        return replyRes(
          c,
          await recOps.mintCode(c.var.actor.id, raw, c.req.header("cookie")),
          (r) => c.json(r.data, 201),
        );
      },
    )
    .get(
      "/people/:personId/recorder-connections",
      r2("listRecorderConnections"),
      O.selfOnlyMw,
      async (c) => {
        if (!recOps)
          return c.json(
            { recorderConnections: [], extensionIds: [], nextCursor: null },
            200,
          );
        const listed = await recOps.listConnections(c.var.actor.id);
        return c.json(
          {
            recorderConnections: listed.connections,
            extensionIds: listed.extensionIds,
            nextCursor: null,
          },
          200,
        );
      },
    )
    .delete(
      "/people/:personId/recorder-connections/:recorderConnectionId",
      r2("deleteRecorderConnection", 204),
      O.selfOnlyMw,
      async (c) =>
        recOps
          ? replyRes(
              c,
              await recOps.revokeConnection(
                c.var.actor.id,
                c.req.param("recorderConnectionId"),
              ),
              () => c.body(null, 204),
            )
          : noRecorder(c),
    )
    .get(
      "/people/:personId/recordings",
      r2("listRecordings", {
        querySchema: z.object({ cursor: z.string().optional() }),
      }),
      O.selfOnlyMw,
      async (c) => {
        if (!recOps || !recorder?.recordings)
          return c.json(
            { recordings: [], unavailable: "unavailable", nextCursor: null },
            200,
          );
        return replyRes(
          c,
          await recOps.listRecordings(
            c.var.actor.id,
            c.req.query("cursor") ?? null,
          ),
          (r) =>
            c.json(
              {
                recordings: r.data.recordings ?? [],
                ...(r.data.unavailable
                  ? { unavailable: r.data.unavailable }
                  : {}),
                nextCursor: r.data.nextCursor ?? null,
              },
              200,
            ),
        );
      },
    );
}

export type HostRecorderRoutes = ReturnType<typeof createHostRecorderRoutes>;
