import * as H from "../hc-client";
import type * as M from "../models";

const B = "/boundaries";
const C = "/capabilities";
const N = "/network-policies";
type Txt = H.Wr<"text", string>;

export const batchUpdateCapabilities = H.p0<
  { changes: M.CapabilityChange[]; authoring?: M.Authoring },
  { saved: M.CapabilityChange[] }
>(`${C}/batch-update`);
export const deleteNetworkPolicy = H.d1(N);
export const getBoundaries = H.g0<M.Boundaries>(B);
export const getPersonCapabilities = H.g1<M.PersonCapabilities>("/people", C);
export const listCapabilities = H.q0<M.CapabilityPage>(C);
export const listNetworkPolicies = H.q0<M.NetworkPolicyPage>(N);
export const previewCapabilityChanges = H.p0<
  { changes: M.CapabilityChangeToCheck[] },
  M.CapabilityPreview
>(`${C}/preview`);
export const replaceBoundaries = H.u0<
  {
    mode: "enforce" | "dry-run";
    deny?: string[];
    allow?: string[];
    labels?: M.BoundariesInputLabels;
    authoring?: M.Authoring;
  },
  M.Boundaries
>(B);
export const replaceNetworkPolicy = H.u1<M.NetworkPolicyInput, M.NetworkPolicy>(
  N,
);
export const replayBoundaries = H.p0<
  { boundaries: M.BoundariesDraft; limit?: number },
  {
    scanned: number;
    wouldRefuse: number;
    wouldAllow: number;
    unchanged: number;
    changes: M.BoundaryReplayChange[];
  }
>(`${B}/replay`);
export const replayNetworkPolicy = H.p0<
  M.NetworkPolicyCandidate,
  M.NetworkReplayReport
>(`${N}/replay`);
export const stopPersonComputers = H.x1<{
  stopped: string[];
  failed: { computer: string; reason: string }[];
}>("/people", "/stop-computers");
export const translateBoundary = H.p0<Txt, M.BoundaryTranslation>(
  `${B}/translate`,
);
export const translateCapabilityChanges = H.p0<Txt, M.CapabilityTranslation>(
  `${C}/translate`,
);
export const translateNetworkPolicy = H.p0<Txt, M.NetworkTranslation>(
  `${N}/translate`,
);
export const updateCapability = H.k1<M.UpdateCapabilityRequest, M.Capability>(
  C,
);
