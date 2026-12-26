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
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed))
    return { ok: false, error: ENTERPRISE_DAYS_ERROR };
  return {
    ok: true,
    days: Math.min(Math.max(Number.parseInt(trimmed, 10), 1), 365),
  };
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

export const hasEnterpriseControls = () => enterpriseControls() !== undefined;
export const isSsoRequiredActive = () =>
  enterpriseControls()?.snapshot()?.settings.ssoRequired === true;

export async function readCallerCapabilities(
  actorId: string,
): Promise<{ capabilities: Record<string, boolean>; enforced: boolean }> {
  const controls = enterpriseControls();
  return controls
    ? { capabilities: await controls.capabilitiesFor(actorId), enforced: true }
    : { capabilities: { ...DEFAULT_CAPABILITIES }, enforced: false };
}

export const readEnterpriseOverview = (): Promise<
  ServiceOutcome<EnterpriseOverview>
> =>
  withControls(async (controls) => {
    const [rows, settings, groups, network, servers] = await Promise.all([
      controls.store.capabilityRows(),
      controls.store.settings(),
      controls.store.groups(),
      controls.store.networkPolicies(),
      controls.deps.database
        .select({
          id: mcpServers.id,
          title: mcpServers.title,
          url: mcpServers.url,
        })
        .from(mcpServers),
    ]);
    const env = controls.deps.env ?? process.env;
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
          roles: Object.fromEntries(
            rows
              .filter((r) => r.scopeKind === "role" && r.capability === cap)
              .map((r) => [r.scopeId, r.allowed]),
          ),
          groups: Object.fromEntries(
            rows
              .filter((r) => r.scopeKind === "group" && r.capability === cap)
              .map((r) => [r.scopeId, r.allowed]),
          ),
        })),
        settings,
        groups,
        network: network.map((r) => ({ ...r, updatedAt: String(r.updatedAt) })),
        defaultDestinations: DEFAULT_EGRESS_DESTINATIONS,
        mcpServers: servers,
        builtInModel: controls.deps.builtInModel ?? null,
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
  withControls(async (controls) => {
    const checked = parseSettingEntry(key, value);
    if (!checked.ok) return fail(400, checked.error);
    const { entry } = checked;
    if (
      entry.key === "ssoRequired" &&
      entry.value === true &&
      !(await hasIdentityProvider(controls.deps.database))
    ) {
      return fail(
        409,
        "Register an identity provider before requiring SSO, or nobody but the break-glass administrators can sign in.",
      );
    }
    const before = (await controls.store.settings())[entry.key];
    await persistSetting(controls.store, entry, actor.email);
    await controls.refresh();
    await recordAuditEvent(controls.deps.auditStore, {
      eventType: "enterprise.setting_changed",
      targetType: "enterprise_setting",
      targetId: entry.key,
      actorUserId: actor.id,
      payload: {
        setting: entry.key,
        before,
        after: entry.value,
        by: actor.email,
      },
    });
    if (entry.key === "ssoRequired" && entry.value === true) {
      const { recorders, database, initialAdminEmails = [] } = controls.deps;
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
      await recordAuditEvent(controls.deps.auditStore, {
        eventType: "auth.sessions_revoked",
        targetType: "enterprise_setting",
        targetId: entry.key,
        actorUserId: actor.id,
        payload: { reason: "sso_required", ended },
      });
    }
    return { ok: true, data: { key: entry.key, value: entry.value } };
  });

export const batchSetCapabilities = (
  actor: AuthenticatedActor,
  changes: readonly CapabilityScopeChange[],
): Promise<ServiceOutcome<{ saved: CapabilityScopeChange[] }>> =>
  withControls(async (controls) => {
    const saved: CapabilityScopeChange[] = [];
    for (const raw of changes) {
      if (!isCapability(raw.capability)) {
        return fail(400, "Name a capability, a scope and true, false or null.");
      }
      const scopeId = raw.scopeKind === "organization" ? "" : raw.scopeId;
      if (
        raw.scopeKind === "role" &&
        scopeId !== "admin" &&
        scopeId !== "user"
      ) {
        return fail(400, 'A role is "admin" or "user".');
      }
      if (raw.scopeKind === "group" && !scopeId)
        return fail(400, "Name the group.");
      const input: CapabilityScopeChange = {
        scopeKind: raw.scopeKind,
        scopeId,
        capability: raw.capability,
        allowed: raw.allowed,
      };
      await controls.store.setCapability(input, actor.email);
      await recordAuditEvent(controls.deps.auditStore, {
        eventType: "capability.changed",
        targetType: "capability",
        targetId: input.capability,
        actorUserId: actor.id,
        payload: {
          ...input,
          title: CAPABILITY_LABELS[raw.capability].title,
          by: actor.email,
        },
      });
      saved.push(input);
    }
    await controls.refresh();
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
  withControls(async (controls) => {
    const parsedRules = parseEgressRules(input.rules);
    if (!parsedRules.ok) return fail(400, parsedRules.error);
    const norm = {
      scopeKind: input.scopeKind,
      scopeId: input.scopeKind === "organization" ? "" : input.scopeId,
      mode: input.mode,
      rules: parsedRules.rules,
      locked: input.locked,
    };
    if (norm.scopeKind === "group" && !norm.scopeId)
      return fail(400, "Name the group.");
    await controls.store.setNetworkPolicy(norm, actor.email);
    await controls.refresh();
    void controls.pushNetworkPolicies();
    await recordAuditEvent(controls.deps.auditStore, {
      eventType: "network_policy.changed",
      targetType: "network_policy",
      targetId:
        norm.scopeKind === "group" ? `group:${norm.scopeId}` : "organization",
      actorUserId: actor.id,
      payload: {
        ...norm,
        ruleCount: norm.rules.length,
        by: actor.email,
        ...(input.authoring ? { authoring: input.authoring } : {}),
      },
    });
    return { ok: true, data: { saved: norm } };
  });

export const deleteEnterpriseNetworkPolicy = (
  actor: AuthenticatedActor,
  scopeKind: "organization" | "group",
  scopeId: string,
): Promise<ServiceOutcome<{ removed: boolean }>> =>
  withControls(async (controls) => {
    const removed = await controls.store.removeNetworkPolicy(
      scopeKind,
      scopeId,
    );
    await controls.refresh();
    void controls.pushNetworkPolicies();
    await recordAuditEvent(controls.deps.auditStore, {
      eventType: "network_policy.removed",
      targetType: "network_policy",
      targetId: scopeKind === "group" ? `group:${scopeId}` : "organization",
      actorUserId: actor.id,
      payload: { scopeKind, scopeId, removed, by: actor.email },
    });
    return { ok: true, data: { removed } };
  });

export const readEnterpriseModelUsage = (
  rawDays: string | null,
): Promise<ServiceOutcome<Record<string, unknown>>> =>
  withControls(async (controls) => {
    const parsed = parseEnterpriseDays(rawDays);
    if (!parsed.ok) return fail(400, parsed.error);
    const [summary, recent] = await Promise.all([
      controls.store.modelUsageSummary(parsed.days),
      controls.store.recentModelUsage(50),
    ]);
    const emails = await controls.store.usersById([
      ...new Set(recent.flatMap((r) => (r.userId ? [r.userId] : []))),
    ]);
    return {
      ok: true,
      data: {
        days: parsed.days,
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
  withControls(async (controls) => {
    const parsed = parseEnterpriseActionsLimit(rawLimit);
    if (!parsed.ok) return fail(400, parsed.error);
    return {
      ok: true,
      data: { actions: await controls.store.actions(parsed.limit) },
    };
  });

export const stopEnterpriseMemberComputers = (
  actor: AuthenticatedActor,
  userId: string,
): Promise<ServiceOutcome<{ stopped: string[]; failed: unknown[] }>> =>
  withControls(async (controls) => {
    const r = await controls.terminateMemberComputers(userId, {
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
  withControls(async (controls) => ({
    ok: true,
    data: (await controls.terminateInactiveComputers()) ?? {
      stopped: [],
      skipped: "another server is sweeping, or the sweep is off",
    },
  }));

export const readEnterpriseProactiveUsage = (
  rawDays: string | null,
): Promise<ServiceOutcome<Record<string, unknown>>> =>
  withControls(async (controls) => {
    const parsed = parseMetricsDays(rawDays);
    if (!parsed.ok) return fail(400, parsed.error);
    const [capabilityRows, admins, settings] = await Promise.all([
      controls.store.capabilityRows(),
      controls.store.adminIds(),
      controls.store.settings(),
    ]);
    const metrics = await proactiveMetrics(controls.deps.database, {
      days: parsed.days,
      dailyRuns: settings.proactiveDailyRuns,
      capabilityRows,
      admins,
    });
    return { ok: true, data: metrics as Record<string, unknown> };
  });
