import * as H from "../hc-client";
import type * as M from "../models";
export const callComponentFunction = H.p2<
  M.ComponentCallRequest,
  { allowed: boolean; data: unknown; reason: string | null }
>("/bots", "/components", "/call");
export const createHostAccessGrant = H.p1<
  H.Wr<"botId", string>,
  M.HostAccessGrant
>("/people", "/host-access/grants");
export const createRecorderConnectCode = H.p1<
  { via: "web" | "desktop" },
  { code: string; expiresAt: string }
>("/people", "/recorder-connect-codes");
export const deleteHostAccessGrant = H.d2("/people", "/host-access/grants");
export const deleteRecorderConnection = H.d2(
  "/people",
  "/recorder-connections",
);
export const getHostAccess = H.g1<{
  connected: boolean;
  desktop: boolean;
  grants: M.HostAccessGrant[];
  pending: M.HostAccessOperation[];
}>("/people", "/host-access");
export const listComponents = H.q0<
  H.Pg<"components", M.Component>,
  { kind?: string; limit?: number; cursor?: string }
>("/components");
export const listRecorderConnections = H.q1<
  {
    recorderConnections: M.ListedRecorderConnection[];
    extensionIds: string[];
    nextCursor: string | null;
  },
  H.Cp
>("/people", "/recorder-connections");
export const listRecordings = H.q1<{
  recordings: M.Recording[];
  unavailable?: "unavailable" | "unreachable";
  nextCursor: string | null;
}>("/people", "/recordings");
export const stopHostAccess = H.x1("/people", "/host-access/stop");
