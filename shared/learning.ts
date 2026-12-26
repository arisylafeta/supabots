/** Server-owned Automatic Learning configuration; contains no credentials. */
export type LearningTarget = { containerId: string; revision?: string };
export type LearningSettings = {
  enabled: boolean;
  defaultTarget: LearningTarget | null;
  /** Missing inherits the default; null explicitly excludes this Bot. */
  agents: Record<string, LearningTarget | null>;
  /** Who reviews what a person's own Learning space proposes. Missing means "admins". */
  personalReview?: LearningPersonalReview;
  /** Whether proposals are approved without a review. Only the personal edition reads it; there, missing means true. */
  autoApprove?: boolean;
};

/**
 * A small projection of Inspector: evidence and credentials stay in Intelligence.
 *
 * Read from Intelligence's Inspector panel where it serves one. An Intelligence with no dashboard
 * serves none, and the same answer is read from the project key's own Learning routes, which do
 * not count waiting conversations, published Skills or Insights: those are null then, and so is
 * every link, since there is no dashboard to link to.
 */
export type LearningOverview = {
  configuration:
    | "not_configured"
    | "invalid"
    | "configured"
    | "selection_required";
  container?: { id: string; name: string };
  pendingThreadCount: number | null;
  pendingCandidateCount: number;
  publishedSkillCount: number | null;
  insightCount: number | null;
  hasActiveRun: boolean;
  latestRunStatus: string | null;
  links: {
    learning: string | null;
    candidates: string | null;
    runs: string | null;
  };
  /** Why Learning can't run on this machine's model, and what to do. Absent when it can. */
  modelProblem?: string;
};

/** A Skill change Intelligence proposed, as Admin → Automatic learning and Settings → Learning list it. */
export type LearningProposal = {
  id: string;
  title: string;
  description: string;
  /** Why Intelligence proposes it. */
  reason: string;
  operation: "add" | "update" | "remove";
  /**
   * `pending_review`, `approved` or `rejected`. The list can grow: a status this app doesn't know is
   * read as neither waiting nor decided.
   */
  status: string;
  createdAt: string;
  reviewedAt: string | null;
};

/** One piece of what a proposal was learned from: a conversation's cited messages, or a recording. */
export type LearningEvidence =
  | {
      kind: "conversation";
      /** Intelligence's id for the conversation. */
      id: string;
      title: string | null;
      /** False when the conversation is gone or could not be read. */
      available: boolean;
      messages: {
        id: string;
        role: "user" | "assistant" | "tool";
        content: string;
      }[];
    }
  | {
      kind: "recording";
      /** Intelligence's id for the recording. */
      id: string;
      /** The recording's title, or null when it has none or could not be read. */
      title: string | null;
      available: boolean;
      eventCount: number;
      /** The names of the cited events, in order. */
      events: string[];
    };

/** Everything a person needs to decide on a proposal: the files it publishes and why. */
export type LearningProposalDetail = LearningProposal & {
  /** Every file the Skill would publish. SKILL.md first. */
  files: { path: string; content: string }[];
  /** The Insights behind it, each with its evidence, or null where that could not be read. */
  insights: {
    id: string;
    statement: string;
    impact: string;
    evidence: LearningEvidence[] | null;
  }[];
};

/**
 * Who else's Bots use the Skills learned in a person's own Learning space. `closed`, the default: only their own Bots.
 * `open`: every Bot in this OpenBot. `choose`: every Bot, for the Skills the person opens one by one.
 */
export const LEARNING_SHARING_MODES = ["closed", "open", "choose"] as const;
export type LearningSharingMode = (typeof LEARNING_SHARING_MODES)[number];

/** Who reviews what a person's own Learning space proposes: the administrators, or the people themselves. */
export const LEARNING_PERSONAL_REVIEW = ["admins", "people"] as const;
export type LearningPersonalReview = (typeof LEARNING_PERSONAL_REVIEW)[number];

/** One Skill published in the person's own Learning space, and whether they opened it to every Bot (under `choose`). */
export type PersonalLearnedSkill = {
  name: string;
  description: string;
  open: boolean;
  /** Who approved it into the space; null when no approval is on record, which counts as an administrator's; also always null for skills from a Bot's conversations, which keep no record. */
  approvedBy: "person" | "admin" | null;
  /** Where the person's request to share it with every Bot stands; "none" when there is no record. */
  sharing: "none" | "requested" | "approved" | "declined";
};

/** Settings, Learning: the person's sharing choice and the Skills in their own space. */
export type PersonalLearningSharing = {
  mode: LearningSharingMode;
  /** Whether an administrator lets people open their Skills to every Bot. While it is false only `closed` takes effect:
   * a choice made before stays saved, and applies again once it is true. */
  sharingAllowed: boolean;
  /** The Skills published in the person's own space, read the way a run reads them (none yet is an empty list), or null
   * when they could not be read, and then `unavailable` says why. */
  skills: PersonalLearnedSkill[] | null;
  /** `off`: Automatic Learning is off in this OpenBot. `unavailable`: Intelligence did not deliver them (its Learning
   * delivery is off, the space does not exist yet, or it could not be reached). */
  unavailable?: "off" | "unavailable";
};

/** One run of Learning over a container, as the Learning screens list it. */
export type LearningRunSummary = {
  id: string;
  status:
    | "queued"
    | "freezing"
    | "batching"
    | "reducing"
    | "finalizing"
    | "succeeded"
    | "failed";
  trigger: "automatic" | "manual";
  proposals: number | null;
  insights: number | null;
  failureCode: string | null;
  /** Why a failed run stopped, said for the person, with what to do. Null or absent unless it failed. */
  failure?: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
};

/** A learned Skill's files. SKILL.md first; `text` is null for a binary file. */
export type LearnedSkillContent = {
  name: string;
  description: string;
  files: { path: string; text: string | null }[];
};

/** A recording of the person's own that a published Skill was learned from. */
export type LearnedSkillRecording = {
  /** Intelligence's id for the recording (its trajectory). */
  id: string;
  /** The recording's title, or null when it has none or it could not be read. */
  title: string | null;
  /** False when Intelligence no longer has the recording. */
  available: boolean;
};

/**
 * One published Skill as Settings, Learning opens it. `recordings` names the person's own recordings it was learned
 * from, read through the proposals Intelligence published it from; absent where that could not be read or does not
 * apply (a skill learned from conversations, or an admin's view).
 */
export type LearnedSkillDetail = LearnedSkillContent & {
  recordings?: LearnedSkillRecording[];
};

/** Where a person's Learning comes from: a container of recordings or of conversations. */
export type LearningSource = {
  containerId: string;
  kind: "recordings" | "conversations";
  label: string;
};

/** The person's own review of what their sources proposed. `proposals` and `latestRun` are null when they could not be read. */
export type PersonalReview = {
  canReview: boolean;
  /** Null outside the personal edition, where there is no automatic approval. */
  autoApprove: boolean | null;
  /**
   * How many proposals opening the page approved automatically; 0 when no sweep ran, as in the team edition. The server
   * always sends it; optional so a reader written before it still type-checks.
   */
  approved?: number;
  /**
   * Why Learning can't run on this machine at all, in a sentence for the person (OpenBot Desktop signed in with a model
   * Learning can't use). Absent when nothing is known to be wrong.
   */
  modelProblem?: string;
  sources: (LearningSource & {
    proposals: LearningProposal[] | null;
    latestRun: LearningRunSummary | null;
    /** Set when Learning is switched off in Intelligence (or, for now, not in its licence), so there is nothing to read. */
    unavailable?: "learning-off";
  })[];
};
