import type { QueryClient } from "@tanstack/react-query";
import {
  deleteReviewerGuidance,
  replaceReviewerGuidance,
} from "@/lib/api/domains/enterprise";
import { invMut, once } from "@/lib/api/every-page";
import { organizationId } from "@/lib/api/request";
import { reviewerGuidanceKeys } from "./queries";

const FALLBACK = "The guidance for auto-review couldn't be saved.";

/** Save auto-review guidance (server validates before saving). */
export const saveReviewerGuidanceMutationOptions = (qc: QueryClient) =>
  invMut(qc, [reviewerGuidanceKeys.all], (text: string) =>
    replaceReviewerGuidance(organizationId(), { text }, once(), {
      fallback: FALLBACK,
    }),
  );

/** Remove auto-review guidance. */
export const removeReviewerGuidanceMutationOptions = (qc: QueryClient) =>
  invMut(qc, [reviewerGuidanceKeys.all], () =>
    deleteReviewerGuidance(organizationId(), once(), {
      fallback: "The guidance for auto-review couldn't be removed.",
    }),
  );
