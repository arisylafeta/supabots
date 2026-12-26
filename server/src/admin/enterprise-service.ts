import type { AuditEventType } from "../audit/events";
import { recordAuditEvent } from "../audit/sink";
import type { AuthenticatedActor } from "../auth/guards";
import { scimStatus } from "../auth/scim";
import {
  hasIdentityProvider,
  peopleWithoutSso,
  revokeSessionsWithoutSso,
} from "../auth/sso-required";
import {
  DEFAULT_EGRESS_DESTINATIONS,
  parseEgressRules,
} from "../computer/policy-network";
import { mcpServers } from "../db/schema";
import { parsePageLimit } from "../paging";
import { otelConfigured } from "../telemetry/otel";
import {
  CAPABILITIES,
  CAPABILITY_LABELS,
  DEFAULT_CAPABILITIES,
  isCapability,
} from "./capabilities";
import { ACTION_RECORD_RETENTION_DAYS, enterpriseControls } from "./controls";
import { parseMetricsDays, proactiveMetrics } from "./proactive-metrics";
import { parseSettingEntry, persistSetting } from "./route-settings";

export const ENTERPRISE_DAYS_ERROR =
  'Query parameter "days" must be a positive integer.';

export function parseEnterpriseDays(
  raw: string | null,
): { ok: true; days: number } | { ok: false; error: string } {
  if (raw === null || raw.trim() === "") return { ok: true, days: 30 };
  const t = raw.trim();
  return /^\d+$/.test(t)
    ? { ok: true, days: Math.min(Math.max(Number.parseInt(t, 10), 1), 365) }
    : { ok: false, error: ENTERPRISE_DAYS_ERROR };
}

export function parseEnterpriseActionsLimit(
  raw: string | null,
): { ok: true; limit: number } | { ok: false; error: string } {
  const parsed = parsePageLimit(raw, 500);
  return parsed.ok ? { ok: true, limit: parsed.limit ?? 100 } : parsed;
}

export type ServiceOutcome<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly status: 400 | 403 | 404 | 409 | 503;
      readonly detail: string;
      readonly code?: string;
    };

export interface EnterpriseCapabilityRow {
  readonly capability: string;
  readonly title: string;
  readonly description: string;
  readonly default: boolean;
  readonly organization: boolean | null;
  readonly roles: Record<string, boolean>;
  readonly groups: Record<string, boolean>;
}
export interface EnterpriseNetworkPolicyRow {
  readonly scopeKind: string;
  readonly scopeId: string;
  readonly mode: string;
  readonly rules: unknown[];
  readonly locked: boolean;
  readonly updatedBy: string | null;
  readonly updatedAt: string;
}
export interface EnterpriseOverview {
  readonly capabilities: EnterpriseCapabilityRow[];
  readonly settings: Record<string, unknown>;
  readonly groups: string[];
  readonly network: EnterpriseNetworkPolicyRow[];
  readonly defaultDestinations: readonly string[];
  readonly mcpServers: Array<{ id: string; title: string; url: string }>;
  readonly builtInModel: string | null;
  readonly scim: ReturnType<typeof scimStatus>;
  readonly otel: { readonly configured: boolean };
  readonly actionRecordRetentionDays: number;
}
export interface CapabilityScopeChange {
  readonly scopeKind: "organization" | "role" | "group";
  readonly scopeId: string;
  readonly capability: string;
  readonly allowed: boolean | null;
}

const UNAVAILABLE = {
  ok: false as const,
  status: 503 as const,
  detail: "Admin settings aren't available on this server.",
  code: "admin_settings_unavailable",
};
const fail = (status: 400 | 403 | 404 | 409 | 503, detail: string) => ({
  ok: false as const,
  status,
  detail,
});
type Controls = NonNullable<ReturnType<typeof enterpriseControls>>;
const withControls = async <T>(
  fn: (controls: Controls) => Promise<ServiceOutcome<T>>,
): Promise<ServiceOutcome<T>> => {
  const c = enterpriseControls();
  return c ? fn(c) : UNAVAILABLE;
};
const audit = (
  c: Controls,
  actor: AuthenticatedActor,
  eventType: AuditEventType,
  targetType: string,
  targetId: string,
  payload: Record<string, unknown>,
) =>
  recordAuditEvent(c.deps.auditStore, {
    eventType,
    targetType,
    targetId,
    actorUserId: actor.id,
    payload,
  });
const netTarget = (kind: string, id: string) =>
  kind === "group" ? `group:${id}` : "organization";

export const hasEnterpriseControls = () => enterpriseControls() !== undefined;
export const isSsoRequiredActive = () =>
  enterpriseControls()?.snapshot()?.settings.ssoRequired === true;

export async function readCallerCapabilities(actorId: string) {
  const c = enterpriseControls();
  return c
    ? { capabilities: await c.capabilitiesFor(actorId), enforced: true }
    : { capabilities: { ...DEFAULT_CAPABILITIES }, enforced: false };
}

export const readEnterpriseOverview = (): Promise<
  ServiceOutcome<EnterpriseOverview>
> =>
  withControls(async (c) => {
    const [rows, settings, groups, network, servers] = await Promise.all([
      c.store.capabilityRows(),
      c.store.settings(),
      c.store.groups(),
      c.store.networkPolicies(),
      c.deps.database
        .select({
          id: mcpServers.id,
          title: mcpServers.title,
          url: mcpServers.url,
        })
        .from(mcpServers),
    ]);
    const env = c.deps.env ?? process.env;
    const scopeMap = (cap: string, kind: "role" | "group") =>
      Object.fromEntries(
        rows
          .filter((r) => r.scopeKind === kind && r.capability === cap)
          .map((r) => [r.scopeId, r.allowed]),
      );
    return {
      ok: true,
      data: {
        capabilities: CAPABILITIES.map((cap) => ({
          capability: cap,
          ...CAPABILITY_LABELS[cap],
          default: DEFAULT_CAPABILITIES[cap],
          organization:
            rows.find(
              (r) => r.scopeKind === "organization" && r.capability === cap,
            )?.allowed ?? null,
          roles: scopeMap(cap, "role"),
          groups: scopeMap(cap, "group"),
        })),
        settings,
        groups,
        network: network.map((r) => ({ ...r, updatedAt: String(r.updatedAt) })),
        defaultDestinations: DEFAULT_EGRESS_DESTINATIONS,
        mcpServers: servers,
        builtInModel: c.deps.builtInModel ?? null,
        scim: scimStatus(env),
        otel: { configured: otelConfigured(env) },
        actionRecordRetentionDays: ACTION_RECORD_RETENTION_DAYS,
      },
    };
  });

export const updateEnterpriseSetting = (
  actor: AuthenticatedActor,
  key: string,
  value: unknown,
): Promise<ServiceOutcome<{ key: string; value: unknown }>> =>
  withControls(async (c) => {
    const checked = parseSettingEntry(key, value);
    if (!checked.ok) return fail(400, checked.error);
    const { entry } = checked;
    if (
      entry.key === "ssoRequired" &&
      entry.value === true &&
      !(await hasIdentityProvider(c.deps.database))
    )
      return fail(
        409,
        "Register an identity provider before requiring SSO, or nobody but the break-glass administrators can sign in.",
      );
    const before = (await c.store.settings())[entry.key];
    await persistSetting(c.store, entry, actor.email);
    await c.refresh();
    await audit(
      c,
      actor,
      "enterprise.setting_changed",
      "enterprise_setting",
      entry.key,
      {
        setting: entry.key,
        before,
        after: entry.value,
        by: actor.email,
      },
    );
    if (entry.key === "ssoRequired" && entry.value === true) {
      const { recorders, database, initialAdminEmails = [] } = c.deps;
      if (recorders) {
        const signingOut = await peopleWithoutSso(
          database,
          initialAdminEmails,
          await recorders.holders(),
          actor.id,
        );
        try {
          for (const userId of signingOut)
            await recorders.signOut(userId, "sso_required");
        } catch {
          return fail(
            503,
            "SSO is now required, but not everybody could be signed out yet. Save it again to finish.",
          );
        }
      }
      const ended = await revokeSessionsWithoutSso(
        database,
        initialAdminEmails,
        actor.id,
      );
      await audit(
        c,
        actor,
        "auth.sessions_revoked",
        "enterprise_setting",
        entry.key,
        {
          reason: "sso_required",
          ended,
        },
      );
    }
    return { ok: true, data: { key: entry.key, value: entry.value } };
  });

export const batchSetCapabilities = (
  actor: AuthenticatedActor,
  changes: readonly CapabilityScopeChange[],
): Promise<ServiceOutcome<{ saved: CapabilityScopeChange[] }>> =>
  withControls(async (c) => {
    const saved: CapabilityScopeChange[] = [];
    for (const raw of changes) {
      if (!isCapability(raw.capability))
        return fail(400, "Name a capability, a scope and true, false or null.");
      const scopeId = raw.scopeKind === "organization" ? "" : raw.scopeId;
      if (raw.scopeKind === "role" && scopeId !== "admin" && scopeId !== "user")
        return fail(400, 'A role is "admin" or "user".');
      if (raw.scopeKind === "group" && !scopeId)
        return fail(400, "Name the group.");
      const input: CapabilityScopeChange = { ...raw, scopeId };
      await c.store.setCapability(input, actor.email);
      await audit(
        c,
        actor,
        "capability.changed",
        "capability",
        input.capability,
        {
          ...input,
          title: CAPABILITY_LABELS[raw.capability].title,
          by: actor.email,
        },
      );
      saved.push(input);
    }
    await c.refresh();
    return { ok: true, data: { saved } };
  });

export const saveEnterpriseNetworkPolicy = (
  actor: AuthenticatedActor,
  input: {
    scopeKind: "organization" | "group";
    scopeId: string;
    mode: "allow_all" | "defaults_plus_allowlist" | "allowlist_only";
    rules: unknown[];
    locked: boolean;
    authoring?: { source: "english"; text: string };
  },
): Promise<ServiceOutcome<{ saved: Record<string, unknown> }>> =>
  withControls(async (c) => {
    const parsed = parseEgressRules(input.rules);
    if (!parsed.ok) return fail(400, parsed.error);
    const norm = {
      scopeKind: input.scopeKind,
      scopeId: input.scopeKind === "organization" ? "" : input.scopeId,
      mode: input.mode,
      rules: parsed.rules,
      locked: input.locked,
    };
    if (norm.scopeKind === "group" && !norm.scopeId)
      return fail(400, "Name the group.");
    await c.store.setNetworkPolicy(norm, actor.email);
    await c.refresh();
    void c.pushNetworkPolicies();
    await audit(
      c,
      actor,
      "network_policy.changed",
      "network_policy",
      netTarget(norm.scopeKind, norm.scopeId),
      {
        ...norm,
        ruleCount: norm.rules.length,
        by: actor.email,
        ...(input.authoring ? { authoring: input.authoring } : {}),
      },
    );
    return { ok: true, data: { saved: norm } };
  });

export const deleteEnterpriseNetworkPolicy = (
  actor: AuthenticatedActor,
  scopeKind: "organization" | "group",
  scopeId: string,
): Promise<ServiceOutcome<{ removed: boolean }>> =>
  withControls(async (c) => {
    const removed = await c.store.removeNetworkPolicy(scopeKind, scopeId);
    await c.refresh();
    void c.pushNetworkPolicies();
    await audit(
      c,
      actor,
      "network_policy.removed",
      "network_policy",
      netTarget(scopeKind, scopeId),
      { scopeKind, scopeId, removed, by: actor.email },
    );
    return { ok: true, data: { removed } };
  });

export const readEnterpriseModelUsage = (
  rawDays: string | null,
): Promise<ServiceOutcome<Record<string, unknown>>> =>
  withControls(async (c) => {
    const p = parseEnterpriseDays(rawDays);
    if (!p.ok) return fail(400, p.error);
    const [summary, recent] = await Promise.all([
      c.store.modelUsageSummary(p.days),
      c.store.recentModelUsage(50),
    ]);
    const emails = await c.store.usersById([
      ...new Set(recent.flatMap((r) => (r.userId ? [r.userId] : []))),
    ]);
    return {
      ok: true,
      data: {
        days: p.days,
        summary,
        recent: recent.map((r) => ({
          ...r,
          email: r.userId ? (emails.get(r.userId) ?? null) : null,
        })),
      },
    };
  });

export const readEnterpriseComputerActions = (
  rawLimit: string | null,
): Promise<ServiceOutcome<{ actions: unknown[] }>> =>
  withControls(async (c) => {
    const p = parseEnterpriseActionsLimit(rawLimit);
    return p.ok
      ? { ok: true, data: { actions: await c.store.actions(p.limit) } }
      : fail(400, p.error);
  });

export const stopEnterpriseMemberComputers = (
  actor: AuthenticatedActor,
  userId: string,
): Promise<ServiceOutcome<{ stopped: string[]; failed: unknown[] }>> =>
  withControls(async (c) => {
    const r = await c.terminateMemberComputers(userId, {
      id: actor.id,
      email: actor.email,
    });
    return {
      ok: true,
      data: { stopped: r.stopped ?? [], failed: r.failed ?? [] },
    };
  });

export const stopEnterpriseInactiveComputers = (): Promise<
  ServiceOutcome<Record<string, unknown>>
> =>
  withControls(async (c) => ({
    ok: true,
    data: (await c.terminateInactiveComputers()) ?? {
      stopped: [],
      skipped: "another server is sweeping, or the sweep is off",
    },
  }));

export const readEnterpriseProactiveUsage = (
  rawDays: string | null,
): Promise<ServiceOutcome<Record<string, unknown>>> =>
  withControls(async (c) => {
    const p = parseMetricsDays(rawDays);
    if (!p.ok) return fail(400, p.error);
    const [capabilityRows, admins, settings] = await Promise.all([
      c.store.capabilityRows(),
      c.store.adminIds(),
      c.store.settings(),
    ]);
    const metrics = await proactiveMetrics(c.deps.database, {
      days: p.days,
      dailyRuns: settings.proactiveDailyRuns,
      capabilityRows,
      admins,
    });
    return { ok: true, data: { ...metrics } };
  });
