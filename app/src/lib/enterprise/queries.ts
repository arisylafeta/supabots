import { queryOptions } from "@tanstack/react-query";
import {
  getPersonCapabilities,
  listCapabilities,
  listNetworkPolicies,
  replayNetworkPolicy,
} from "@/lib/api/domains/governance";
import {
  getModelUsage,
  getOrganizationSettings,
  listComputerActions,
} from "@/lib/api/domains/org-settings";
import { allPages } from "@/lib/api/every-page";
import type {
  NetworkPolicy as ApiNetworkPolicy,
  NetworkReplayReport as ApiNetworkReplayReport,
  Capability,
  CapabilityId,
  ComputerAction,
  EgressRule as EgressRuleEntry,
  ModelUsage,
  NetworkMode as NetworkModeName,
  NetworkPolicyCandidateScopeKind,
  OrganizationSettingsContext,
  OrganizationSettingsContextComputerMode,
  OrganizationSettingValues,
  PersonCapabilities,
} from "@/lib/api/models";
import { idempotencyKey, organizationId } from "@/lib/api/request";

export type CapabilityKey = CapabilityId;
export type CapabilitySetting = Omit<Capability, "id" | "teams"> & {
  capability: CapabilityKey;
  teams: Record<string, boolean>;
};
export type EgressRule = EgressRuleEntry;
export type NetworkMode = NetworkModeName;
export type NetworkScopeKind = NetworkPolicyCandidateScopeKind;
export type NetworkPolicy = Omit<ApiNetworkPolicy, "id">;

/** Whether a policy is of a kind this app knows, and so can list, open and save. */
export function knownNetworkScope<T extends { scopeKind: string }>(
  policy: T,
): policy is T & { scopeKind: NetworkScopeKind } {
  return (
    policy.scopeKind === "organization" ||
    policy.scopeKind === "team" ||
    policy.scopeKind === "group"
  );
}

export type EnterpriseSettings = Required<
  Omit<OrganizationSettingValues, "context">
>;
export type EnterpriseOverview = {
  capabilities: CapabilitySetting[];
  settings: EnterpriseSettings;
  groups: string[];
  network: NetworkPolicy[];
  defaultDestinations: string[];
  mcpServers: OrganizationSettingsContext["apps"];
  builtInModel: string | null;
  scim: OrganizationSettingsContext["scim"];
  otel: OrganizationSettingsContext["otel"];
  actionRecordRetentionDays: number;
};
export type ModelUsageSummary = Omit<
  ModelUsage["summary"][number],
  "source"
> & { source: "configured" | "observed" | "unknown" };
export type ModelUsageRow = ModelUsage["recent"][number];
export type ActionRecord = ComputerAction;
export type CheckInSkipReason =
  | "off_admin"
  | "off_person"
  | "paused"
  | "capped"
  | "unreachable"
  | "no_sources"
  | "busy";

export const enterpriseKeys = {
  all: ["enterprise"] as const,
  overview: () => ["enterprise", "overview"] as const,
  modelUsage: (days: number) =>
    ["enterprise", "model-usage", { days }] as const,
  actions: () => ["enterprise", "actions"] as const,
  checkIns: (days: 7 | 30) => ["enterprise", "check-ins", { days }] as const,
  networkReplay: (candidate: NetworkCandidate) =>
    ["enterprise", "network-replay", candidate] as const,
  computerMode: () => ["enterprise", "computer-mode"] as const,
};

export type ComputerMode = NonNullable<OrganizationSettingsContextComputerMode>;
const OVERVIEW_FALLBACK = "Could not load enterprise controls";

export function computerModeQueryOptions() {
  return queryOptions({
    queryKey: enterpriseKeys.computerMode(),
    queryFn: async ({ signal }): Promise<ComputerMode | null> =>
      (
        await getOrganizationSettings(organizationId(), {
          signal,
          fallback: OVERVIEW_FALLBACK,
        })
      ).context.computerMode ?? null,
  });
}

export type NetworkCandidate = {
  scopeKind: NetworkScopeKind;
  scopeId: string;
  mode: NetworkMode;
  rules: EgressRule[];
  locked: boolean;
};
export type NetworkReplayReport = ApiNetworkReplayReport;
export type NetworkReplayHost = NetworkReplayReport["hosts"][number];

export function networkReplayQueryOptions(candidate: NetworkCandidate) {
  return queryOptions({
    queryKey: enterpriseKeys.networkReplay(candidate),
    queryFn: ({ signal }): Promise<NetworkReplayReport> =>
      replayNetworkPolicy(
        organizationId(),
        candidate,
        { "Idempotency-Key": idempotencyKey() },
        {
          signal,
          fallback: "Couldn't check this list against recent page visits.",
        },
      ),
  });
}

export function enterpriseOverviewQueryOptions() {
  return queryOptions({
    queryKey: enterpriseKeys.overview(),
    queryFn: async ({ signal }): Promise<EnterpriseOverview> => {
      const org = organizationId();
      const options = { signal, fallback: OVERVIEW_FALLBACK };
      const [settings, capabilities, network] = await Promise.all([
        getOrganizationSettings(org, options),
        allPages("capabilities", (p) => listCapabilities(org, p, options)),
        allPages("networkPolicies", (p) =>
          listNetworkPolicies(org, p, options),
        ),
      ]);
      const { context, ...values } = settings;
      return {
        capabilities: capabilities.map(({ id, teams, ...capability }) => ({
          capability: id,
          ...capability,
          teams: teams ?? {},
        })),
        settings: values,
        groups: context.directoryGroups,
        network: network.map(({ id: _id, ...policy }) => policy),
        defaultDestinations: context.defaultDestinations,
        mcpServers: context.apps,
        builtInModel: context.builtInModel,
        scim: context.scim,
        otel: context.otel,
        actionRecordRetentionDays: context.actionRecordRetentionDays,
      };
    },
  });
}

export function modelUsageQueryOptions(days = 30) {
  return queryOptions({
    queryKey: enterpriseKeys.modelUsage(days),
    queryFn: async ({
      signal,
    }): Promise<{
      summary: ModelUsageSummary[];
      recent: ModelUsageRow[];
    }> => {
      const usage = await getModelUsage(
        organizationId(),
        { days },
        { signal, fallback: "Could not load model usage" },
      );
      return {
        summary: usage.summary as ModelUsageSummary[],
        recent: usage.recent,
      };
    },
  });
}

export function actionRecordsQueryOptions() {
  return queryOptions({
    queryKey: enterpriseKeys.actions(),
    queryFn: async ({ signal }): Promise<ActionRecord[]> =>
      (
        await listComputerActions(
          organizationId(),
          { limit: 50 },
          { signal, fallback: "Could not load recorded actions" },
        )
      ).computerActions,
  });
}

export type MyCapabilities = PersonCapabilities;

export function myCapabilitiesQueryOptions() {
  return queryOptions({
    queryKey: ["enterprise", "me"] as const,
    queryFn: ({ signal }): Promise<MyCapabilities> =>
      getPersonCapabilities(organizationId(), "me", {
        signal,
        fallback: "Couldn't load what Supabots allows.",
      }),
  });
}
