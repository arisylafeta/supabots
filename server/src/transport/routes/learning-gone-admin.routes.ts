import {
  goneHandler,
  type OrgContext,
  orgFactory,
  requireOrgAdmin,
  tagOp,
} from "../org";

const r = tagOp("Learning");
const L = "/settings/learning";
const G =
  "Learning has been removed. Bots still remember personal memories and standing rules.";
export const learningGone = goneHandler(G, "learning_removed");
export const learningAdminGone = (c: OrgContext) =>
  requireOrgAdmin(c, "Only an admin can manage Learning.") ?? learningGone(c);

/** Retired Learning admin endpoints returning RFC-9457 410 Gone (12 chained routes). */
export function createLearningGoneAdminRoutes() {
  const g = learningAdminGone;
  return orgFactory
    .createApp()
    .get(L, r("getLearningSettings"), g)
    .patch(L, r("updateLearningSettings"), g)
    .post(`${L}/create-container`, r("createAutomaticLearningSpace"), g)
    .get(`${L}/overview`, r("getLearningOverview"), g)
    .get(`${L}/skills`, r("listPublishedSkills"), g)
    .get(`${L}/skills/:skillName`, r("getPublishedSkill"), g)
    .get(`${L}/proposals`, r("listLearningProposals"), g)
    .get(`${L}/proposals/:proposalId`, r("getLearningProposal"), g)
    .post(`${L}/proposals/:proposalId/approve`, r("approveLearningProposal"), g)
    .post(`${L}/proposals/:proposalId/reject`, r("rejectLearningProposal"), g)
    .get(`${L}/insights/:insightId/evidence`, r("getLearningEvidence"), g)
    .get(`${L}/runs`, r("listOrganizationLearningRuns"), g);
}

export type LearningGoneAdminRoutes = ReturnType<
  typeof createLearningGoneAdminRoutes
>;
