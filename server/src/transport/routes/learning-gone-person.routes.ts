import { type OrgContext, orgFactory, selfOnly, tagOp } from "../org";
import { learningGone } from "./learning-gone-admin.routes";

const r = tagOp("Learning");
const P = "/people/:personId";
const LP = `${P}/learning-proposals`;
const LS = `${P}/learned-skills/:skillName`;
const g = (c: OrgContext) =>
  (c.var.actor.role === "admin" ? null : selfOnly(c)) ?? learningGone(c);

/** Retired per-person Learning endpoints returning RFC-9457 410 Gone (13 chained routes). */
export function createLearningGonePersonRoutes() {
  return orgFactory
    .createApp()
    .get(`${P}/learning-settings`, r("getPersonLearningSettings"), g)
    .patch(`${P}/learning-settings`, r("updatePersonLearningSettings"), g)
    .get(`${P}/learning-review`, r("getPersonLearningReview"), g)
    .get(LP, r("listPersonLearningProposals"), g)
    .get(`${LP}/:proposalId`, r("getPersonLearningProposal"), g)
    .post(`${LP}/:proposalId/approve`, r("approvePersonLearningProposal"), g)
    .post(`${LP}/:proposalId/reject`, r("rejectPersonLearningProposal"), g)
    .get(
      `${P}/learning-insights/:insightId/evidence`,
      r("getPersonLearningEvidence"),
      g,
    )
    .post(`${P}/learning-runs`, r("startPersonLearningRun"), g)
    .get(`${P}/recording-titles`, r("getRecordingTitles"), g)
    .get(LS, r("getLearnedSkill"), g)
    .patch(LS, r("updateLearnedSkill"), g)
    .post(`${LS}/share`, r("requestSkillSharing"), g);
}

export type LearningGonePersonRoutes = ReturnType<
  typeof createLearningGonePersonRoutes
>;
