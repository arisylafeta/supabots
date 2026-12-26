import type { QueryClient } from "@tanstack/react-query";
import { checkSetup } from "@/lib/api/domains/org-settings";
import { invMut, once } from "@/lib/api/every-page";
import { organizationId } from "@/lib/api/request";
import { type SetupChecklist, setupKeys } from "./queries";

/** Re-probe deployment setup on the server and invalidate the cached checklist. */
export const recheckSetupMutationOptions = (queryClient: QueryClient) =>
  invMut(
    queryClient,
    [setupKeys.all],
    (): Promise<SetupChecklist> =>
      checkSetup(organizationId(), once(), {
        fallback: "Couldn't check your setup.",
      }),
  );
