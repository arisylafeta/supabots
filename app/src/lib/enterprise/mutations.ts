import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import { agentKeys } from "@/lib/agents/queries";
import {
  deleteNetworkPolicy,
  replaceNetworkPolicy,
  stopPersonComputers,
  updateCapability,
} from "@/lib/api/domains/governance";
import {
  stopInactiveComputers,
  updateOrganizationSettings,
} from "@/lib/api/domains/org-settings";
import { invMut, once } from "@/lib/api/every-page";
import type { CapabilityChangeScopeKind } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { ClientError } from "@/lib/client";
import { modelKeys } from "@/lib/models/queries";
import {
  type CapabilityKey,
  type EgressRule,
  type EnterpriseSettings,
  enterpriseKeys,
  type NetworkMode,
  type NetworkScopeKind,
} from "./queries";

const FALLBACK = "Couldn't save that setting. Try again.";

/** `allowed: null` removes the switch at that scope, so it inherits again. */
export const setCapabilityMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    /*
     * A Bot's profile says whether its computer of its own is in effect, which is decided from its
     * owner's "Isolated Bots" switch, so a switch changing is a change to Bots as well.
     */
    [enterpriseKeys.all, agentKeys.all],
    async ({
      scopeKind,
      scopeId,
      capability,
      allowed,
    }: {
      scopeKind: CapabilityChangeScopeKind;
      scopeId: string;
      capability: CapabilityKey;
      allowed: boolean | null;
    }) => {
      // One level of one switch: the organization's, one role's by name, one team's by id, or one
      // directory group's by name.
      await updateCapability(
        organizationId(),
        capability,
        scopeKind === "organization"
          ? { organization: allowed }
          : scopeKind === "role"
            ? { roles: { [scopeId]: allowed } }
            : scopeKind === "team"
              ? { teams: { [scopeId]: allowed } }
              : { groups: { [scopeId]: allowed } },
        once(),
        { fallback: FALLBACK },
      );
    },
  );

export const setEnterpriseSettingMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    /*
     * The model switch and allowlist change what the composer's picker offers, which the server
     * reads through them, so the picker's catalogue is asked again too.
     */
    [enterpriseKeys.all, modelKeys.all],
    async (v: { key: keyof EnterpriseSettings; value: unknown }) => {
      await updateOrganizationSettings(
        organizationId(),
        { [v.key]: v.value },
        once(),
        { fallback: FALLBACK },
      );
    },
  );

export const setNetworkPolicyMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [enterpriseKeys.all],
    async ({
      scopeKind,
      scopeId,
      ...policy
    }: {
      scopeKind: NetworkScopeKind;
      scopeId: string;
      mode: NetworkMode;
      rules: EgressRule[];
      locked: boolean;
      /** The sentence the list was written from, recorded with the save. */
      authoring?: { source: "english"; text: string };
    }) => {
      await replaceNetworkPolicy(
        organizationId(),
        networkPolicyId(scopeKind, scopeId),
        policy,
        once(),
        { fallback: FALLBACK },
      );
    },
  );

export const removeNetworkPolicyMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [enterpriseKeys.all],
    async (v: { scopeKind: NetworkScopeKind; scopeId: string }) => {
      try {
        await deleteNetworkPolicy(
          organizationId(),
          networkPolicyId(v.scopeKind, v.scopeId),
          once(),
          { fallback: FALLBACK },
        );
      } catch (error) {
        // Already gone, as by another admin a moment ago: what was asked for is so.
        if (
          error instanceof ClientError &&
          error.code === "NETWORK_POLICY_NOT_FOUND"
        )
          return;
        throw error;
      }
    },
  );

/** Stop a member's Bots' computers. Disks are kept; each Bot starts fresh next session. */
export const terminateMemberComputersMutationOptions = () =>
  mutationOptions({
    mutationFn: (
      userId: string,
    ): Promise<{
      /** The computers stopped: `person:<id>`, and `bot:<id>` for each of their Bots' own. */
      stopped: string[];
      failed: { computer: string; reason: string }[];
    }> =>
      stopPersonComputers(organizationId(), userId, once(), {
        fallback: "Could not stop that person's computers",
      }),
  });

export const terminateInactiveComputersMutationOptions = () =>
  mutationOptions({
    mutationFn: (): Promise<{ stopped: string[] }> =>
      stopInactiveComputers(organizationId(), once(), {
        fallback: "Could not sweep inactive computers",
      }),
  });

/**
 * A network policy's address in the API: `organization`, `team:` and the team's id, or `group:` and
 * the directory group's name.
 */
function networkPolicyId(scopeKind: NetworkScopeKind, scopeId: string): string {
  return scopeKind === "organization"
    ? "organization"
    : `${scopeKind}:${scopeId}`;
}
