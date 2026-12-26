import { createDirectPluginConnectionsService } from "../../plugins/direct-connections";
import { EPOCH_ISO } from "../org";
import { buildDirectPluginDeps, type PluginTransportDeps } from "./plugins";

export type RawConnectionRow = {
  serverId: string;
  holder?: string;
  connected?: boolean;
  connectedAt?: string | null;
  connectedBy?: string | null;
  accountName?: string | null;
  accountLabel?: string | null;
  canDisconnect?: boolean;
  displayName?: string | null;
  revoked?: boolean;
  scope?: string | null;
  verified?: boolean;
  verifiedAt?: string | null;
  checkable?: boolean;
  probe?: unknown;
  check?: unknown;
  canAddAccount?: boolean;
};

export const isSharedHolder = (r: RawConnectionRow) =>
  r.holder === "shared" || r.holder === "deployment";

export const mapConnectionCheck = (r: RawConnectionRow) =>
  r.check && typeof r.check === "object"
    ? r.check
    : typeof r.verified === "boolean"
      ? {
          verified: r.verified,
          verifiedAt: r.verifiedAt ?? null,
          checkedAction: r.probe ?? null,
          checkable: Boolean(r.checkable),
        }
      : null;

export const mapPersonConnection = (r: RawConnectionRow) => ({
  appId: r.serverId,
  connectedAt: r.connectedAt ?? EPOCH_ISO,
  revoked: Boolean(r.revoked),
  scope: r.scope ?? null,
  accountLabel:
    typeof r.accountLabel === "string" && r.accountLabel.trim()
      ? r.accountLabel.trim()
      : null,
  canDisconnect:
    typeof r.canDisconnect === "boolean" ? r.canDisconnect : !r.revoked,
  check: mapConnectionCheck(r),
  canAddAccount: Boolean(r.canAddAccount),
});

export const mapSharedConnection = (appId: string, r?: RawConnectionRow) =>
  !r
    ? {
        appId,
        connected: false,
        connectedAt: null,
        connectedBy: null,
        accountName: null,
        check: null,
      }
    : {
        appId: r.serverId,
        connected:
          typeof r.connected === "boolean"
            ? r.connected
            : !r.revoked && Boolean(r.connectedAt),
        connectedAt: r.connectedAt ?? null,
        connectedBy: r.connectedBy ?? null,
        accountName:
          r.accountName ??
          (typeof r.displayName === "string" ? r.displayName : null),
        check: mapConnectionCheck(r),
      };

const isRec = (v: unknown): v is Record<string, unknown> =>
  Boolean(v && typeof v === "object" && !Array.isArray(v));

export function mapConnectStartPayload(raw: Record<string, unknown> | null) {
  if (!isRec(raw)) return raw;
  if (raw.next === "consent" || raw.next === "form" || raw.next === "connected")
    return raw;
  if (typeof raw.authorizationUrl === "string")
    return { next: "consent" as const, authorizationUrl: raw.authorizationUrl };
  if (Array.isArray(raw.fields)) {
    const g = isRec(raw.guide) ? raw.guide : null;
    return {
      next: "form" as const,
      fields: raw.fields.map((e) =>
        isRec(e)
          ? { ...e, default: typeof e.default === "string" ? e.default : null }
          : e,
      ),
      guide: g
        ? {
            steps: typeof g.steps === "string" ? g.steps : "",
            url: typeof g.url === "string" ? g.url : null,
          }
        : null,
    };
  }
  if (raw.connected === true)
    return {
      next: "connected" as const,
      verified: typeof raw.verified === "boolean" ? raw.verified : null,
      checkedAction:
        typeof raw.checkedAction === "string"
          ? raw.checkedAction
          : typeof raw.probe === "string"
            ? raw.probe
            : null,
    };
  return raw;
}

const renameField =
  (from: string, to: string, fallback?: Record<string, unknown>) =>
  (raw: Record<string, unknown> | null) => {
    if (!isRec(raw)) return fallback ?? raw;
    const { [from]: oldVal, [to]: newVal, ...rest } = raw;
    const val = newVal !== undefined ? newVal : oldVal;
    return { ...rest, ...(val !== undefined ? { [to]: val } : {}) };
  };

export const mapRecheckPayload = renameField("probe", "checkedAction");
export const mapDisconnectPayload = renameField(
  "vendorRevocationRequested",
  "revocationRequested",
  { disconnected: true },
);

const UNREADABLE_AUTH =
  "Couldn't read what this account allows right now. Try again in a moment.";

export function mapActionAuthorizations(raw: Record<string, unknown> | null) {
  if (!isRec(raw))
    return { readable: false, reason: UNREADABLE_AUTH, actions: [] };
  const actions = Array.isArray(raw.actions)
    ? raw.actions.map((e) =>
        isRec(e) && e.state === "needs-operator"
          ? { ...e, state: "needs-admin" }
          : e,
      )
    : [];
  if (typeof raw.readable === "boolean")
    return {
      readable: raw.readable,
      reason: typeof raw.reason === "string" ? raw.reason : null,
      actions,
    };
  const only = actions.length === 1 && isRec(actions[0]) ? actions[0] : null;
  if (
    only?.state === "unknown" &&
    typeof only.action === "string" &&
    !only.action.includes(".")
  )
    return {
      readable: false,
      reason: typeof only.reason === "string" ? only.reason : UNREADABLE_AUTH,
      actions: [],
    };
  return { readable: true, reason: null, actions };
}

export type ConnectionTransportDeps = PluginTransportDeps;
export const buildConnectionService = (deps: ConnectionTransportDeps) => {
  const directDeps = buildDirectPluginDeps(deps);
  return directDeps ? createDirectPluginConnectionsService(directDeps) : null;
};
