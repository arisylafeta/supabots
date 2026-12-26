import { queryOptions } from "@tanstack/react-query";
import { getSetupChecklist } from "@/lib/api/domains/org-settings";
import type { SetupChecklist } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { isOrganizationAdmin } from "@/lib/auth/roles";

/** The setup checklist, as the server decided it for the person asking. See server/src/setup/checklist.ts. */
export type { SetupChecklist };
export type SetupRow = SetupChecklist["rows"][number];
export type SetupRowId = SetupRow["id"];
export type SetupStatus = SetupRow["status"];
export type SetupFix = NonNullable<SetupRow["fix"]>;

export const setupKeys = {
  all: ["setup"] as const,
  checklist: () => ["setup", "checklist"] as const,
};

export function setupChecklistQueryOptions() {
  return queryOptions({
    queryKey: setupKeys.checklist(),
    queryFn: ({ signal }): Promise<SetupChecklist> =>
      getSetupChecklist(organizationId(), {
        signal,
        fallback: "Couldn't check your setup.",
      }),
  });
}

/** Who may open Settings → Setup: an admin, or the one person running locally. */
export function mayOpenSetup(
  user: { role?: string } | null | undefined,
  capabilities: { localEvaluation: boolean } | undefined,
): boolean {
  return (
    isOrganizationAdmin(user?.role) || capabilities?.localEvaluation === true
  );
}
