import {
  goneHandler,
  type OrgContext,
  orgFactory,
  selfOnly,
  tagOp,
} from "../org";

const route = tagOp("Learning");

const GONE =
  "Learning has been removed. Bots still remember personal memories and standing rules.";
const personGone = (c: OrgContext) =>
  (c.var.actor.role === "admin" ? null : selfOnly(c)) ??
  goneHandler(GONE, "learning_removed")(c);

/** Retired per-person Learning endpoints returning RFC-9457 410 Gone (13 chained routes). */
export function createLearningGonePersonRoutes() {
  return orgFactory
    .createApp()
    .get(
      "/people/:personId/learning-settings",
      route("getPersonLearningSettings"),
      personGone,
    )
    .patch(
      "/people/:personId/learning-settings",
      route("updatePersonLearningSettings"),
      personGone,
    )
    .get(
      "/people/:personId/learning-review",
      route("getPersonLearningReview"),
      personGone,
    )
    .get(
      "/people/:personId/learning-proposals",
      route("listPersonLearningProposals"),
      personGone,
    )
    .get(
      "/people/:personId/learning-proposals/:proposalId",
      route("getPersonLearningProposal"),
      personGone,
    )
    .post(
      "/people/:personId/learning-proposals/:proposalId/approve",
      route("approvePersonLearningProposal"),
      personGone,
    )
    .post(
      "/people/:personId/learning-proposals/:proposalId/reject",
      route("rejectPersonLearningProposal"),
      personGone,
    )
    .get(
      "/people/:personId/learning-insights/:insightId/evidence",
      route("getPersonLearningEvidence"),
      personGone,
    )
    .post(
      "/people/:personId/learning-runs",
      route("startPersonLearningRun"),
      personGone,
    )
    .get(
      "/people/:personId/recording-titles",
      route("getRecordingTitles"),
      personGone,
    )
    .get(
      "/people/:personId/learned-skills/:skillName",
      route("getLearnedSkill"),
      personGone,
    )
    .patch(
      "/people/:personId/learned-skills/:skillName",
      route("updateLearnedSkill"),
      personGone,
    )
    .post(
      "/people/:personId/learned-skills/:skillName/share",
      route("requestSkillSharing"),
      personGone,
    );
}

export type LearningGonePersonRoutes = ReturnType<
  typeof createLearningGonePersonRoutes
>;
