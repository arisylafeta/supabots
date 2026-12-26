import { goneHandler, orgFactory, requireOrgAdmin, tagOp } from "../org";

const route = tagOp("Learning");

const GONE =
  "Learning has been removed. Bots still remember personal memories and standing rules.";
const adminGone = (c: Parameters<typeof requireOrgAdmin>[0]) =>
  requireOrgAdmin(c, "Only an admin can manage Learning.") ??
  goneHandler(GONE, "learning_removed")(c);

/** Retired Learning admin endpoints returning RFC-9457 410 Gone (12 chained routes). */
export function createLearningGoneAdminRoutes() {
  return orgFactory
    .createApp()
    .get("/settings/learning", route("getLearningSettings"), adminGone)
    .patch("/settings/learning", route("updateLearningSettings"), adminGone)
    .post(
      "/settings/learning/create-container",
      route("createAutomaticLearningSpace"),
      adminGone,
    )
    .get("/settings/learning/overview", route("getLearningOverview"), adminGone)
    .get("/settings/learning/skills", route("listPublishedSkills"), adminGone)
    .get(
      "/settings/learning/skills/:skillName",
      route("getPublishedSkill"),
      adminGone,
    )
    .get(
      "/settings/learning/proposals",
      route("listLearningProposals"),
      adminGone,
    )
    .get(
      "/settings/learning/proposals/:proposalId",
      route("getLearningProposal"),
      adminGone,
    )
    .post(
      "/settings/learning/proposals/:proposalId/approve",
      route("approveLearningProposal"),
      adminGone,
    )
    .post(
      "/settings/learning/proposals/:proposalId/reject",
      route("rejectLearningProposal"),
      adminGone,
    )
    .get(
      "/settings/learning/insights/:insightId/evidence",
      route("getLearningEvidence"),
      adminGone,
    )
    .get(
      "/settings/learning/runs",
      route("listOrganizationLearningRuns"),
      adminGone,
    );
}

export type LearningGoneAdminRoutes = ReturnType<
  typeof createLearningGoneAdminRoutes
>;
