import {
  checkReviewerGuidance as checkReviewerGuidanceRequest,
  replayReviewerGuidance,
} from "@/lib/api/domains/enterprise";
import { once } from "@/lib/api/every-page";
import { organizationId } from "@/lib/api/request";
import type { GuidanceBacktest } from "./queries";

export type GuidanceReading = {
  summary: string | null;
  explanation: string;
  check: { ok: true } | { ok: false; error: string };
};

/** The longest guidance the server takes. */
export const GUIDANCE_LIMIT = 2000;

export const checkReviewerGuidance = (text: string): Promise<GuidanceReading> =>
  checkReviewerGuidanceRequest(organizationId(), { text }, once(), {
    fallback: "Couldn't check the guidance. Try again.",
  }) as Promise<GuidanceReading>;

export const backtestReviewerGuidance = (
  text: string,
): Promise<GuidanceBacktest> =>
  replayReviewerGuidance(organizationId(), { text }, once(), {
    fallback: "Couldn't test the guidance on recent requests.",
  });
