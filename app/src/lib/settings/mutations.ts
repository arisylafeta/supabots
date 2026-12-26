import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import { updateStandingInstructions } from "@/lib/api/domains/people";
import { once } from "@/lib/api/every-page";
import { organizationId } from "@/lib/api/request";
import { settingsKeys } from "./queries";

/** Save standing instructions and seed the cache with the server-trimmed reply. */
export const saveInstructionsMutationOptions = (qc: QueryClient) =>
  mutationOptions({
    mutationFn: async (instructions: string): Promise<string> =>
      (
        await updateStandingInstructions(
          organizationId(),
          "me",
          { instructions },
          once(),
          { fallback: "Your standing instructions could not be saved" },
        )
      ).instructions,
    onSuccess: (saved) => qc.setQueryData(settingsKeys.instructions(), saved),
  });
