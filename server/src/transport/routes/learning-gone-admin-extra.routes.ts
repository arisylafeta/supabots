import { orgFactory, tagOp } from "../org";
import { learningAdminGone as g } from "./learning-gone-admin.routes";

const r = tagOp("Learning");
const S = "/skill-sharing-requests";

/** Retired Learning admin extra endpoints returning RFC-9457 410 Gone (6 chained routes). */
export function createLearningGoneAdminExtraRoutes() {
  return orgFactory
    .createApp()
    .post("/settings/learning/runs", r("startLearningRun"), g)
    .get("/bots/:botId/learning-status", r("getBotLearningStatus"), g)
    .get("/personal-learning-proposals", r("listPersonalLearningProposals"), g)
    .get(S, r("listSkillSharingRequests"), g)
    .post(
      `${S}/:skillSharingRequestId/approve`,
      r("approveSkillSharingRequest"),
      g,
    )
    .post(
      `${S}/:skillSharingRequestId/decline`,
      r("declineSkillSharingRequest"),
      g,
    );
}

export type LearningGoneAdminExtraRoutes = ReturnType<
  typeof createLearningGoneAdminExtraRoutes
>;
