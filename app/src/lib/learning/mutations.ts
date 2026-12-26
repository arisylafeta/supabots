import type {
  LearningPersonalReview,
  LearningSharingMode,
} from "@openbot/shared/learning";
import type { QueryClient } from "@tanstack/react-query";
import {
  approvePersonLearningProposal,
  approveSkillSharing,
  declineSkillSharing,
  rejectPersonLearningProposal,
  requestSkillSharing,
  startOrganizationLearningRun,
  startPersonLearningRun,
  updateLearnedSkill,
  updateLearningSettings,
  updatePersonLearningSettings,
} from "@/lib/api/domains/memory";
import { invMut, once } from "@/lib/api/every-page";
import type {
  LearningReview,
  LearningRun,
  PersonLearningChoices,
  SkillSharingOutcomeSharing,
} from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { type LearningSettings, learningKeys } from "./queries";

const FALLBACK = "Couldn't save your Learning settings. Try again.";
const DECISION_FALLBACK = "Couldn't save your decision. Try again.";
const LEARN_NOW_FALLBACK = "Couldn't start Learning. Try again.";
const ME = "me";

const reviewPersonProposal = (v: {
  personId: string;
  containerId: string;
  proposalId: string;
  decision: "approve" | "reject";
}): Promise<LearningReview> =>
  (v.decision === "approve"
    ? approvePersonLearningProposal
    : rejectPersonLearningProposal)(
    organizationId(),
    v.personId,
    v.proposalId,
    once(),
    { containerId: v.containerId },
    { fallback: DECISION_FALLBACK },
  );

export const setLearningSharingModeMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [learningKeys.personal],
    (mode: LearningSharingMode): Promise<PersonLearningChoices> =>
      updatePersonLearningSettings(organizationId(), ME, { mode }, once(), {
        fallback: FALLBACK,
      }),
  );

export const setLearnedSkillOpenMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [learningKeys.personal],
    async (v: { name: string; open: boolean }): Promise<void> => {
      await updateLearnedSkill(
        organizationId(),
        ME,
        v.name,
        { open: v.open },
        once(),
        { fallback: FALLBACK },
      );
    },
  );

export const startLearningRunMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [learningKeys.all],
    (agentId?: string): Promise<LearningRun> =>
      startOrganizationLearningRun(
        organizationId(),
        once(),
        agentId ? { botId: agentId } : {},
        { fallback: LEARN_NOW_FALLBACK },
      ),
  );

export const reviewPersonalProposalMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [learningKeys.all],
    (v: {
      container: string;
      proposalId: string;
      decision: "approve" | "reject";
    }): Promise<LearningReview> =>
      reviewPersonProposal({
        personId: ME,
        containerId: v.container,
        proposalId: v.proposalId,
        decision: v.decision,
      }),
  );

export const startPersonalLearningRunMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [learningKeys.all],
    (container: string): Promise<LearningRun> =>
      startPersonLearningRun(
        organizationId(),
        ME,
        once(),
        { containerId: container },
        { fallback: LEARN_NOW_FALLBACK },
      ),
  );

export const reviewPersonProposalMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [learningKeys.all],
    (v: {
      userId: string;
      containerId: string;
      proposalId: string;
      decision: "approve" | "reject";
    }): Promise<LearningReview> =>
      reviewPersonProposal({
        personId: v.userId,
        containerId: v.containerId,
        proposalId: v.proposalId,
        decision: v.decision,
      }),
  );

export const requestSkillSharingMutationOptions = (qc: QueryClient) =>
  invMut(qc, [learningKeys.all], async (name: string): Promise<void> => {
    await requestSkillSharing(organizationId(), ME, name, once(), {
      fallback: "Couldn't send your request. Try again.",
    });
  });

export const decideSharingMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [learningKeys.all],
    async (v: {
      requestId: string;
      decision: "approve" | "decline";
      requestedAt: string;
    }): Promise<SkillSharingOutcomeSharing> =>
      (
        await (v.decision === "approve"
          ? approveSkillSharing
          : declineSkillSharing)(
          organizationId(),
          v.requestId,
          { requestedAt: v.requestedAt },
          once(),
          { fallback: DECISION_FALLBACK },
        )
      ).sharing,
    "settled",
  );

export const savePersonalReviewMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [learningKeys.all],
    async (personalReview: LearningPersonalReview): Promise<LearningSettings> =>
      (
        await updateLearningSettings(
          organizationId(),
          { personalReview },
          once(),
          { fallback: "Couldn't save who approves. Try again." },
        )
      ).settings,
  );

export const saveAutoApproveMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [learningKeys.all],
    (autoApprove: boolean): Promise<PersonLearningChoices> =>
      updatePersonLearningSettings(
        organizationId(),
        ME,
        { autoApprove },
        once(),
        { fallback: "Couldn't save automatic approval. Try again." },
      ),
  );
