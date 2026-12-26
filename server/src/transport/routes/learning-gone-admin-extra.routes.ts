import { goneHandler, orgFactory, requireOrgAdmin, tagOp } from "../org";

const route = tagOp("Learning");

const GONE =
  "Learning has been removed. Bots still remember personal memories and standing rules.";
const adminGone = (c: Parameters<typeof requireOrgAdmin>[0]) =>
  requireOrgAdmin(c, "Only an admin can manage Learning.") ??
  goneHandler(GONE, "learning_removed")(c);

/** Retired Learning admin extra endpoints returning RFC-9457 410 Gone (6 chained routes). */
export function createLearningGoneAdminExtraRoutes() {
  return orgFactory
    .createApp()
    .post("/settings/learning/runs", route("startLearningRun"), adminGone)
    .get(
      "/bots/:botId/learning-status",
      route("getBotLearningStatus"),
      adminGone,
    )
    .get(
      "/personal-learning-proposals",
      route("listPersonalLearningProposals"),
      adminGone,
    )
    .get(
      "/skill-sharing-requests",
      route("listSkillSharingRequests"),
      adminGone,
    )
    .post(
      "/skill-sharing-requests/:skillSharingRequestId/approve",
      route("approveSkillSharingRequest"),
      adminGone,
    )
    .post(
      "/skill-sharing-requests/:skillSharingRequestId/decline",
      route("declineSkillSharingRequest"),
      adminGone,
    );
}

export type LearningGoneAdminExtraRoutes = ReturnType<
  typeof createLearningGoneAdminExtraRoutes
>;
