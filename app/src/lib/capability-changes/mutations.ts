import type { QueryClient } from "@tanstack/react-query";
import { agentKeys } from "@/lib/agents/queries";
import { batchUpdateCapabilities } from "@/lib/api/domains/governance";
import { invMut, once } from "@/lib/api/every-page";
import { organizationId } from "@/lib/api/request";
import { enterpriseKeys } from "@/lib/enterprise/queries";
import { capabilityChangeKeys } from "./queries";
import type { CapabilityChange } from "./translate";

export type CapabilityChangeAuthoring = { source: "english"; text: string };

/** Save multiple capability changes atomically. */
export const saveCapabilityChangesMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [enterpriseKeys.all, agentKeys.all, capabilityChangeKeys.all],
    (variables: {
      changes: CapabilityChange[];
      authoring?: CapabilityChangeAuthoring;
    }) =>
      batchUpdateCapabilities(organizationId(), variables, once(), {
        fallback: "Couldn't save the changes. Try again.",
      }),
  );
