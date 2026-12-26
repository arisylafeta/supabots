import * as O from "../org";
import * as S from "../schemas";

const route = O.tagOp("Reviewer guidance");

export interface ReviewerGuidanceRouteDeps {
  coworker?: { approvals?: unknown };
}

/** Org-scoped Reviewer Guidance routes (6 chained routes, retired 410 / unconfigured fallback). */
export function createReviewerGuidanceRoutes(deps: ReviewerGuidanceRouteDeps) {
  const hasApprovals = Boolean(deps.coworker?.approvals);
  const gone = O.goneHandler("This endpoint has been removed.", "gone");
  const unconfigured = (c: O.OrgContext) =>
    hasApprovals
      ? gone(c)
      : O.unavail(
          c,
          "Auto-review guidance is not configured on this deployment.",
          "reviewer_guidance_not_configured",
        );

  return O.orgFactory
    .createApp()
    .get(
      "/reviewer-guidance",
      route("getReviewerGuidance", S.reviewerGuidanceSchema),
      O.adminOnly("Only an admin can read auto-review guidance."),
      (c) =>
        hasApprovals
          ? gone(c)
          : c.json({ guidance: null as string | null }, 200),
    )
    .put(
      "/reviewer-guidance",
      route(
        "replaceReviewerGuidance",
        S.reviewerGuidanceTextInputSchema,
        S.reviewerCheckResSchema.extend({ guidance: S.s }),
      ),
      O.adminOnly("Only an admin can save auto-review guidance."),
      unconfigured,
    )
    .delete(
      "/reviewer-guidance",
      route("deleteReviewerGuidance", 204),
      O.adminOnly("Only an admin can remove auto-review guidance."),
      (c) => (hasApprovals ? gone(c) : c.body(null, 204)),
    )
    .post(
      "/reviewer-guidance/check",
      route(
        "checkReviewerGuidance",
        S.reviewerGuidanceTextInputSchema,
        S.reviewerCheckResSchema,
      ),
      O.adminOnly("Only an admin can check auto-review guidance."),
      unconfigured,
    )
    .get(
      "/reviewer-guidance/replay",
      route.list(
        "getReviewerGuidanceReplaySample",
        S.reviewerReplaySampleSchema,
        S.cursorQuerySchema.pick({ limit: true }),
      ),
      O.adminOnly("Only an admin can replay auto-review guidance."),
      (c) =>
        hasApprovals ? gone(c) : c.json({ calls: 0, skippedSafety: 0 }, 200),
    )
    .post(
      "/reviewer-guidance/replay",
      route("replayReviewerGuidance", S.reviewerReplayReqSchema, S.rec),
      O.adminOnly("Only an admin can replay auto-review guidance."),
      unconfigured,
    );
}

export type ReviewerGuidanceRoutes = ReturnType<
  typeof createReviewerGuidanceRoutes
>;
