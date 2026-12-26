import type {
  LearnedSkillDetail,
  LearningProposalDetail,
} from "@openbot/shared/learning";
import { queryOptions, replaceEqualDeep } from "@tanstack/react-query";
import {
  getLearnedSkill,
  getLearningSettings,
  getPersonLearningEvidence,
  getPersonLearningProposal,
  getPersonLearningReview,
  getPersonLearningSettings,
  getPublishedSkill,
  getRecordingTitles,
  listPersonalLearningProposals,
  listPersonLearningProposals,
  listSkillSharingRequests,
} from "@/lib/api/domains/memory";
import { allPages } from "@/lib/api/every-page";
import type {
  LearningOverview as ApiLearningOverview,
  LearningProposal as ApiLearningProposal,
  LearningSettings as ApiLearningSettings,
  LearningConfiguration,
  LearningRun,
  PersonLearning,
  PersonLearningReview,
} from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { assembleProposal } from "./proposal-detail";

const ME = "me";
const PROPOSAL_FALLBACK = "Couldn't load this skill. Try again.";

export type LearningProposal = ApiLearningProposal;
export type LearningSettings = ApiLearningSettings;
export type LearningOverview = ApiLearningOverview;
export type LearningRunSummary = LearningRun;
export type PersonalLearningSharing = PersonLearning;
export type PersonalReview = PersonLearningReview;
export type LearnedSkillSource =
  | { kind: "admin"; agentId?: string }
  | { kind: "personal" }
  | { kind: "person"; userId: string };
export type RecordingSkill = LearningProposal & { container: string };

export const learningKeys = {
  all: ["learning"] as const,
  settings: ["learning", "settings"] as const,
  automatic: ["learning", "automatic"] as const,
  organizationSpace: ["learning", "organization-space"] as const,
  personal: ["learning", "personal"] as const,
  review: ["learning", "review"] as const,
  peopleProposals: ["learning", "people-proposals"] as const,
  sharingRequests: ["learning", "sharing-requests"] as const,
  personProposal: (userId: string, containerId: string, proposalId: string) =>
    [
      "learning",
      "person-proposal",
      { userId, containerId, proposalId },
    ] as const,
  recordingSkills: (title: string, since: number, revision: string) =>
    ["learning", "recording-skills", { title, since, revision }] as const,
  personalProposal: (container: string, proposalId: string) =>
    ["learning", "personal-proposal", { container, proposalId }] as const,
  proposals: (agentId?: string) =>
    ["learning", "proposals", { agentId: agentId ?? null }] as const,
  proposal: (proposalId: string, agentId?: string) =>
    ["learning", "proposal", { proposalId, agentId: agentId ?? null }] as const,
  runs: (agentId?: string) =>
    ["learning", "runs", { agentId: agentId ?? null }] as const,
  skills: (agentId?: string) =>
    ["learning", "skills", { agentId: agentId ?? null }] as const,
  skill: (source: LearnedSkillSource, name: string) =>
    ["learning", "skill", { source, name }] as const,
};

const forBot = (agentId?: string) => (agentId ? { botId: agentId } : {});
const lq = <T, K extends readonly unknown[]>(
  queryKey: K,
  queryFn: (ctx: { signal: AbortSignal }) => Promise<T>,
  enabled?: boolean,
) =>
  queryOptions({
    queryKey,
    retry: false,
    ...(enabled === undefined ? {} : { enabled }),
    queryFn,
  });

const readConfig = (signal?: AbortSignal): Promise<LearningConfiguration> =>
  getLearningSettings(organizationId(), {
    signal,
    fallback: "Learning settings could not be loaded.",
  });

export const personalLearningQueryOptions = () =>
  lq(learningKeys.personal, ({ signal }) =>
    getPersonLearningSettings(organizationId(), ME, {
      signal,
      fallback: "Couldn't load your Learning settings. Try again in a moment.",
    }),
  );

export const learningSettingsQueryOptions = () =>
  queryOptions({
    queryKey: learningKeys.settings,
    queryFn: async ({ signal }): Promise<LearningSettings> =>
      (await readConfig(signal)).settings,
  });

export const learnedSkillQueryOptions = (
  source: LearnedSkillSource,
  name: string,
) =>
  lq(
    learningKeys.skill(source, name),
    ({ signal }): Promise<LearnedSkillDetail> => {
      const options = {
        signal,
        fallback: "Couldn't load this skill. Try again.",
      };
      return source.kind === "admin"
        ? getPublishedSkill(
            organizationId(),
            name,
            forBot(source.agentId),
            options,
          )
        : getLearnedSkill(
            organizationId(),
            source.kind === "personal" ? ME : source.userId,
            name,
            options,
          );
    },
  );

export function personalReviewQueryOptions() {
  return queryOptions({
    queryKey: learningKeys.review,
    retry: false,
    queryFn: ({ signal }): Promise<PersonalReview> =>
      getPersonLearningReview(organizationId(), ME, {
        signal,
        fallback: "Couldn't load your skills to review. Try again in a moment.",
      }),
    refetchInterval: (query) =>
      query.state.error
        ? 60_000
        : query.state.data?.spaces.some(
              (space) =>
                space.latestRun &&
                !["succeeded", "failed"].includes(space.latestRun.status),
            )
          ? 30_000
          : false,
    structuralSharing: (previous, next) =>
      replaceEqualDeep(
        previous,
        keepSeenRuns(
          previous as PersonalReview | undefined,
          next as PersonalReview,
        ),
      ),
  });
}

export function keepSeenRuns(
  previous: PersonalReview | undefined,
  next: PersonalReview,
): PersonalReview {
  if (!previous) return next;
  return {
    ...next,
    spaces: next.spaces.map((space) => {
      if (space.latestRun) return space;
      const seen = previous.spaces.find(
        (before) => before.containerId === space.containerId,
      )?.latestRun;
      return seen ? { ...space, latestRun: seen } : space;
    }),
  };
}

function personProposal(
  personId: string,
  containerId: string,
  proposalId: string,
  signal: AbortSignal,
): Promise<LearningProposalDetail> {
  const space = { containerId };
  return getPersonLearningProposal(
    organizationId(),
    personId,
    proposalId,
    space,
    { signal, fallback: PROPOSAL_FALLBACK },
  ).then((proposal) =>
    assembleProposal(proposal, {
      evidence: (insightId) =>
        getPersonLearningEvidence(
          organizationId(),
          personId,
          insightId,
          space,
          { signal },
        ),
      titles: (ids) =>
        getRecordingTitles(organizationId(), personId, { ids }, { signal }),
    }),
  );
}

export const personalProposalQueryOptions = (
  container: string,
  proposalId: string,
) =>
  lq(learningKeys.personalProposal(container, proposalId), ({ signal }) =>
    personProposal(ME, container, proposalId, signal),
  );

export const peopleProposalsQueryOptions = () =>
  lq(learningKeys.peopleProposals, async ({ signal }) => ({
    people: await allPages("people", (p) =>
      listPersonalLearningProposals(organizationId(), p, {
        signal,
        fallback: "Couldn't load people's skills to review. Try again.",
      }),
    ),
  }));

export const personProposalQueryOptions = (
  userId: string,
  containerId: string,
  proposalId: string,
) =>
  lq(
    learningKeys.personProposal(userId, containerId, proposalId),
    ({ signal }) => personProposal(userId, containerId, proposalId, signal),
  );

export const sharingRequestsQueryOptions = () =>
  lq(learningKeys.sharingRequests, ({ signal }) =>
    allPages("requests", (p) =>
      listSkillSharingRequests(organizationId(), p, {
        signal,
        fallback: "Couldn't load sharing requests. Try again.",
      }),
    ),
  );

export const recordingSkillsQueryOptions = (
  title: string,
  since: number,
  revision: string,
) =>
  lq(
    learningKeys.recordingSkills(title, since, revision),
    async ({ signal }) => ({
      skills: (
        await allPages("skills", (p) =>
          listPersonLearningProposals(
            organizationId(),
            ME,
            { recordingTitle: title, since, ...p },
            {
              signal,
              fallback: "Couldn't read your skills just now. Try again.",
            },
          ),
        )
      ).map((skill) => ({ ...skill.proposal, container: skill.containerId })),
    }),
  );
