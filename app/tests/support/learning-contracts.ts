import { z } from "zod";

const isoDt = z.iso.datetime({ offset: true });
const nextCursor = z.string().max(1024).nullable();

const LearningProposal = z.object({
  id: z.uuid(),
  runId: z.uuid(),
  operation: z.enum(["add", "update", "remove"]),
  status: z.string(),
  title: z.string(),
  description: z.string(),
  reason: z.string(),
  createdAt: isoDt,
  reviewedAt: isoDt.nullable(),
  publishedSkillId: z.string().nullable(),
});
const LearningProposalDetail = LearningProposal.and(
  z.object({
    files: z.array(z.object({ path: z.string(), content: z.string() })),
    insights: z.array(
      z.object({ id: z.uuid(), statement: z.string(), impact: z.string() }),
    ),
  }),
);
const LearningRun = z.object({
  id: z.uuid(),
  status: z.string(),
  triggerSource: z.enum(["automatic", "manual"]),
  proposalCount: z.int().min(0).nullable(),
  insightCount: z.int().min(0).nullable(),
  failureCode: z.string().nullable(),
  failure: z.string().nullable(),
  createdAt: isoDt,
  startedAt: isoDt.nullable(),
  completedAt: isoDt.nullable(),
});
const LearnedSkill = z.object({
  name: z.string(),
  description: z.string(),
  files: z.array(z.object({ path: z.string(), text: z.string().nullable() })),
  recordings: z
    .array(
      z.object({
        id: z.string(),
        title: z.string().nullable(),
        available: z.boolean(),
      }),
    )
    .optional(),
});

export const learningContracts = {
  GetPublishedSkillResponse: LearnedSkill,
  GetLearnedSkillResponse: LearnedSkill,
  UpdateLearnedSkillResponse: z.object({ name: z.string(), open: z.boolean() }),
  RequestSkillSharingResponse: z.object({
    skillName: z.string(),
    sharing: z.enum(["requested", "approved", "declined"]),
  }),
  GetPersonLearningSettingsResponse: z.object({
    mode: z.enum(["closed", "open", "choose"]),
    sharingAllowed: z.boolean(),
    autoApprove: z.boolean().nullable(),
    skills: z
      .array(
        z.object({
          name: z.string(),
          description: z.string(),
          open: z.boolean(),
          approvedBy: z.enum(["person", "admin"]).nullable(),
          sharing: z.enum(["none", "requested", "approved", "declined"]),
        }),
      )
      .nullable(),
    unavailable: z.enum(["off", "unavailable"]).optional(),
  }),
  UpdatePersonLearningSettingsResponse: z.object({
    mode: z.enum(["closed", "open", "choose"]),
    autoApprove: z.boolean().nullable(),
  }),
  GetPersonLearningReviewResponse: z.object({
    canReview: z.boolean(),
    autoApprove: z.boolean().nullable(),
    approved: z.int().min(0),
    modelProblem: z.string().optional(),
    spaces: z.array(
      z.object({
        containerId: z.string().min(1).max(128),
        kind: z.enum(["recordings", "conversations"]),
        label: z.string(),
        proposals: z.array(LearningProposal).nullable(),
        latestRun: LearningRun.nullable(),
        unavailable: z.enum(["learning-off"]).optional(),
      }),
    ),
  }),
  ListPersonLearningProposalsResponse: z.object({
    skills: z.array(
      z.object({
        containerId: z.string().min(1).max(128),
        proposal: LearningProposal,
      }),
    ),
    nextCursor,
  }),
  GetRecordingTitlesResponse: z.object({
    recordings: z.array(
      z.object({ id: z.string(), title: z.string().nullable() }),
    ),
  }),
  GetLearningProposalResponse: LearningProposalDetail,
  GetPersonLearningProposalResponse: LearningProposalDetail,
  ApprovePersonLearningProposalResponse: z.object({
    proposalId: z.uuid(),
    operation: z.enum(["add", "update", "remove"]),
    status: z.enum(["approved", "rejected"]),
    publishedSkillId: z.string().nullable(),
  }),
  GetPersonLearningEvidenceResponse: z.object({
    evidence: z
      .array(
        z.union([
          z.object({
            kind: z.literal("conversation"),
            threadId: z.string(),
            threadName: z.string().nullable(),
            threadPresent: z.boolean(),
            unavailable: z
              .enum(["snapshot-missing", "snapshot-unreadable"])
              .nullable(),
            messageCount: z.int().min(0),
            cited: z.array(
              z.object({
                id: z.string(),
                role: z.enum(["user", "assistant", "tool"]),
                content: z.string(),
              }),
            ),
          }),
          z.object({
            kind: z.literal("recording"),
            trajectoryId: z.string(),
            trajectoryPresent: z.boolean(),
            unavailable: z
              .enum(["snapshot-missing", "snapshot-unreadable"])
              .nullable(),
            eventCount: z.int().min(0),
            events: z.array(
              z.object({
                seq: z.int().min(0),
                name: z.string(),
                offsetMs: z.number(),
              }),
            ),
          }),
        ]),
      )
      .max(100),
  }),
  StartPersonLearningRunResponse: LearningRun,
};

const MemoryRecord = z.object({
  id: z.string(),
  content: z.string(),
  provenance: z.string(),
  sourceId: z.string().nullable(),
  enabled: z.boolean(),
  reviewState: z.enum(["unreviewed", "confirmed", "edited"]),
  formedBy: z.enum(["person", "import", "bot", "intelligence"]),
  formedByBotId: z.string().nullable(),
  sourceApp: z.string().nullable(),
  sourceLink: z.string().nullable(),
  observedAt: isoDt.nullable(),
  scope: z.enum(["user_global", "bot_private"]).optional(),
  kind: z.enum(["semantic", "procedural", "episodic"]).optional(),
  pinned: z.boolean().optional(),
  sourceRef: z.string().nullish(),
  supersededBy: z.string().nullish(),
  isActive: z.boolean().optional(),
  createdAt: isoDt,
  updatedAt: isoDt,
});

export const memoryContracts = {
  ListMemorySourcesResponse: z.object({
    sources: z.array(
      z.object({
        id: z.string(),
        botId: z.string(),
        toolRef: z.string(),
        title: z.string(),
        args: z.record(z.string(), z.unknown()),
        enabled: z.boolean(),
        syncStatus: z.string(),
        syncError: z.string().nullable(),
        lastSyncAt: isoDt.nullable(),
        nextSyncAt: isoDt,
        createdAt: isoDt,
        updatedAt: isoDt,
      }),
    ),
    nextCursor,
  }),
  ListMemorySourceToolsResponse: z.object({
    tools: z.array(
      z.object({
        ref: z.string(),
        title: z.string(),
        description: z.string(),
        inputSchema: z.record(z.string(), z.unknown()),
      }),
    ),
    nextCursor,
  }),
  UpdateMemoryResponse: MemoryRecord,
  CreateMemoryResponse: MemoryRecord,
  ListMemoriesResponse: z.object({
    memories: z.array(MemoryRecord),
    nextCursor,
  }),
};
