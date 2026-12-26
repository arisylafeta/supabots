import { queryOptions } from "@tanstack/react-query";
import type { AuditEvent } from "@/components/audit/audit-cells";
import { previewCapabilityChanges } from "@/lib/api/domains/governance";
import { once } from "@/lib/api/every-page";
import type {
  CapabilityAnswer as ApiCapabilityAnswer,
  CapabilityPreview as ApiCapabilityPreview,
} from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import type { CapabilityKey } from "@/lib/enterprise/queries";
import type { CapabilityChange, CapabilityChangesCheck } from "./translate";

export type CapabilityAnswer = ApiCapabilityAnswer;

/** A person's own recent use of a permission they would lose, as the trail records it. */
export type CapabilityActivity = {
  what: string;
  count: number;
  more: boolean;
  recent: AuditEvent[];
};

export type PreviewCapability = Omit<
  ApiCapabilityPreview["people"][number]["capabilities"][number],
  "capability" | "activity"
> & {
  capability: CapabilityKey;
  activity?: CapabilityActivity;
};

export type PreviewPerson = Omit<
  ApiCapabilityPreview["people"][number],
  "capabilities"
> & {
  capabilities: PreviewCapability[];
};

/** Each member's permissions before and after, decided on the server. */
export type CapabilityPreview = Omit<
  ApiCapabilityPreview,
  "check" | "people"
> & {
  check: CapabilityChangesCheck;
  people: PreviewPerson[];
};

export const capabilityChangeKeys = {
  all: ["capability-changes"] as const,
  preview: (changes: readonly CapabilityChange[]) =>
    ["capability-changes", "preview", { changes }] as const,
};

/** Who these changes would affect, and whether they check. Writes nothing. */
export const capabilityChangesPreviewQueryOptions = (
  changes: readonly CapabilityChange[],
) =>
  queryOptions({
    queryKey: capabilityChangeKeys.preview(changes),
    queryFn: ({ signal }): Promise<CapabilityPreview> =>
      previewCapabilityChanges(
        organizationId(),
        { changes: [...changes] },
        once(),
        { signal, fallback: "Couldn't work out who these changes affect." },
      ) as Promise<CapabilityPreview>,
    retry: false,
  });
