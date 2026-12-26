import * as H from "../hc-client";
import type * as M from "../models";

const L = "/settings/learning";
const P = "/people";
const S = "/skill-sharing-requests";
type BotOpt = { botId?: string };
type CtnOpt = { containerId?: string };
export const approvePersonLearningProposal = H.hq2<M.LearningReview, CtnOpt>(
  "POST",
  P,
  "/learning-proposals",
  "/approve",
);
export const approveSkillSharing = H.p1<
  { requestedAt: string },
  M.SkillSharingOutcome
>(S, "/approve");
export const createMemory = H.p1<M.CreateMemoryRequest, M.Memory>(
  P,
  "/memories",
);
export const createMemorySource = H.p1<
  M.CreateMemorySourceRequest,
  { imported: number; source: M.MemorySource }
>(P, "/memory-sources");
export const declineSkillSharing = H.p1<
  { requestedAt: string },
  M.SkillSharingOutcome
>(S, "/decline");
export const deleteMemory = H.d2(P, "/memories");
export const deleteMemorySource = H.d2(P, "/memory-sources");
export const getLearnedSkill = H.g2<M.LearnedSkill>(P, "/learned-skills");
export const getLearningSettings = H.g0<M.LearningConfiguration>(L);
export const getPersonLearningEvidence = H.q2<M.LearningEvidenceList, CtnOpt>(
  P,
  "/learning-insights",
  "/evidence",
);
export const getPersonLearningProposal = H.q2<M.LearningProposalDetail, CtnOpt>(
  P,
  "/learning-proposals",
);
export const getPersonLearningReview = H.g1<M.PersonLearningReview>(
  P,
  "/learning-review",
);
export const getPersonLearningSettings = H.g1<M.PersonLearning>(
  P,
  "/learning-settings",
);
export const getPublishedSkill = H.q1<M.LearnedSkill, BotOpt>(`${L}/skills`);
export const getRecordingTitles = H.qr1<M.RecordingTitles, { ids: string[] }>(
  P,
  "/recording-titles",
);
export const listMemories = H.q1<M.MemoryPage>(P, "/memories");
export const listMemorySources = H.q1<H.Pg<"sources", M.MemorySource>>(
  P,
  "/memory-sources",
);
export const listMemorySourceTools = H.q1<H.Pg<"tools", M.MemorySourceTool>>(
  "/bots",
  "/memory-source-tools",
);
export const listPersonalLearningProposals = H.q0<
  H.Pg<"people", M.LearningPerson>
>("/personal-learning-proposals");
export const listPersonLearningProposals = H.qr1<
  H.Pg<"skills", M.RecordingSkill>,
  H.Cp & { recordingTitle: string; since: number }
>(P, "/learning-proposals");
export const listSkillSharingRequests =
  H.q0<H.Pg<"requests", M.SkillSharingRequest>>(S);
export const rejectPersonLearningProposal = H.hq2<M.LearningReview, CtnOpt>(
  "POST",
  P,
  "/learning-proposals",
  "/reject",
);
export const requestSkillSharing = H.x2<M.SkillSharingOutcome>(
  P,
  "/learned-skills",
  "/share",
);
export const startOrganizationLearningRun = H.hq0<M.LearningRun, BotOpt>(
  "POST",
  `${L}/runs`,
);
export const startPersonLearningRun = H.hq1<M.LearningRun, CtnOpt>(
  "POST",
  P,
  "/learning-runs",
);
export const syncMemorySource = H.x2<{
  imported: number;
  source: M.MemorySource;
}>(P, "/memory-sources", "/sync");
export const updateLearnedSkill = H.k2<
  H.Wr<"open", boolean>,
  { name: string; open: boolean }
>(P, "/learned-skills");
export const updateLearningSettings = H.k0<
  M.UpdateLearningSettingsRequest,
  M.LearningConfiguration
>(L);
export const updateMemory = H.k2<M.UpdateMemoryRequest, M.Memory>(
  P,
  "/memories",
);
export const updateMemorySource = H.k2<
  H.Wr<"enabled", boolean>,
  M.MemorySource
>(P, "/memory-sources");
export const updatePersonLearningSettings = H.k1<
  { mode?: "closed" | "open" | "choose"; autoApprove?: boolean },
  M.PersonLearningChoices
>(P, "/learning-settings");
