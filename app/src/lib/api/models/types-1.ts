import type { AuditFilters } from "@openbot/shared/audit-filters";
import type { WhatIfAction, WhatIfLabels } from "@openbot/shared/what-if";
import type * as B from "./base";
import type * as I from "./inferred";

export type Authoring = B.EngAuthoring;
export type ApprovalRuleDraftAuthoring = B.EngAuthoring;
export type BotGrantChangesAuthoring = B.EngAuthoring;
export type CapabilityChangeScopeKind = B.ScopeKind4;
export type RuleCheck = { ok: boolean; error?: string; problems?: unknown[] };
export type ReviewerGuidanceCheck = { ok: boolean; error?: string };
export type ApprovalRuleDraftInitiator = { kind: string; id: string | null };
export type ApprovalRuleDraftSubject = {
  file?: string;
  page?: string;
  command?: string;
  folder?: string;
};
export type ApprovalRuleDraftRow = {
  botId: string;
  toolRef: string;
  effect: string;
  scope: string;
  behaviour: I.RuleBehaviour;
};
export type ApprovalRuleDraftProblem = {
  row: number;
  field: "botId" | "toolRef" | "effect" | "scope" | "behaviour";
  message: string;
};
export type ApprovalRuleDraftSavedRule = I.ApprovalRule & {
  revokedAt: string | null;
};
export type ApprovalRuleDraftCheck = {
  ok: boolean;
  error?: string;
  problems?: ApprovalRuleDraftProblem[];
};
export type Approval = {
  id: string;
  status: string;
  decision:
    | "allow_once"
    | "allow_conversation"
    | "allow_always"
    | "deny"
    | "handled"
    | null;
  result: { error?: string } | null;
  createdAt: string;
  decidedAt: string | null;
  consumedAt: string | null;
  completedAt: string | null;
  left?: { done: boolean; message: string; answer: string };
  action: {
    botId: string;
    toolRef: string;
    effect: string;
    scope: string;
    threadId: string;
    toolCallId?: string;
    args?: unknown;
    target?: unknown;
    account?: string;
    policy?: {
      behaviour: "allow" | "ask" | "hand_off" | "deny";
      source: string;
      reason: string;
      kind?: I.ActionKind;
      closed?: boolean;
    };
  };
};
export type PersonApprovalRule = ApprovalRuleDraftRow & {
  id: string;
  account: string | null;
  kind: I.ActionKind | null;
  createdAt: string;
};
export type ApprovalRuleDraftReplayChange = {
  id: string;
  createdAt: string;
  ownerUserId: string | null;
  initiator: ApprovalRuleDraftInitiator;
  bot: string;
  toolRef: string;
  effect: string;
  scope: string;
  subject: ApprovalRuleDraftSubject;
  was: "allow" | "ask" | "hand_off" | "deny";
  wasSource: string;
  would: "allow" | "ask" | "hand_off" | "deny";
  change: "removes_ask" | "adds_ask" | "stricter" | "looser" | "fixed";
  person:
    | "allow_once"
    | "allow_conversation"
    | "allow_always"
    | "deny"
    | "handled"
    | "waiting"
    | "withdrawn"
    | null;
  rule: number;
  reason: string;
};
export type ApprovalRuleDraftReplayReport = {
  scanned: number;
  matched: number;
  changed: number;
  removedAsks: number;
  removedDenied: number;
  addedAsks: number;
  fixed: number;
  changes: ApprovalRuleDraftReplayChange[];
};
export type ApprovalRuleDraftTranslation = {
  rules: {
    botId: string;
    toolRef: string;
    effect: string;
    scope: string;
    behaviour: string;
  }[];
  summary: string | null;
  explanation: string | null;
  check: ApprovalRuleDraftCheck;
  warning: string | null;
};
export type ReviewerGuidanceReplayRow = {
  id: string;
  createdAt: string;
  ownerUserId: string;
  initiator: ApprovalRuleDraftInitiator;
  bot: string;
  toolRef: string;
  effect: string;
  scope: string;
  subject: ApprovalRuleDraftSubject;
  person: "allow_once" | "allow_always" | "deny";
  would: "proceed" | "ask" | "hand_off" | "unreviewed";
  outcome: "agree" | "let_through_denied" | "asked_allowed" | "unreviewed";
  reason: string;
  hadRequest: boolean;
};
export type ReviewerGuidanceReplay = {
  sample: number;
  reviewed: number;
  agreed: number;
  letThroughDenied: number;
  askedAllowed: number;
  unreviewed: number;
  withoutRequest: number;
  skippedSafety: number;
  rows: ReviewerGuidanceReplayRow[];
};
export type AuditFilterLabels = Record<
  "bots" | "people" | "apps" | "rules",
  Record<string, string>
>;
export type AuditVocabulary = {
  bots: { id: string; name: string }[];
  people: { id: string; name: string | null; email: string }[];
  apps: { key: string; name: string }[];
  tools: { app: string; tool: string; calls: number }[];
  rules: { rule: string; name: string | null; refusals: number }[];
};
export type AuditAnswer = {
  answerable: "yes" | "partly" | "no";
  unanswered: string | null;
  filters: AuditFilters;
  reading: string | null;
  labels: AuditFilterLabels;
};
export type ExportAuditEventsParams = {
  eventType?: string;
  excludeEventType?: string;
  excludeCalls?: string;
  actorUserId?: string;
  initiatorKind?: string;
  targetType?: string;
  targetId?: string;
  bot?: string;
  app?: string;
  tool?: string;
  effect?: "read" | "write";
  intent?: string;
  rule?: string;
  from?: string;
  to?: string;
};
export type ListAuditEventsParams = ExportAuditEventsParams & {
  limit?: number;
  cursor?: string;
};
export type WhatIfReading =
  | {
      understood: "yes";
      action: WhatIfAction;
      labels: WhatIfLabels;
      missing: string | null;
    }
  | { understood: "no"; unclear: string };
export type CapabilityAnswer = {
  allowed: boolean;
  decidedBy: string;
  scopeId: string;
};
export type CapabilityChangeToCheck = {
  scopeKind: B.ScopeKind4;
  scopeId?: string;
  capability: string;
  allowed: boolean | null;
};
export type CapabilityChange = {
  scopeKind: B.ScopeKind4;
  scopeId?: string;
  capability: I.CapabilityId;
  allowed: boolean | null;
};
export type CapabilityPreview = {
  check: RuleCheck;
  people: {
    id: string;
    email: string;
    name: string | null;
    role: string;
    groups: string[];
    capabilities: {
      capability: I.CapabilityId;
      title: string;
      before: CapabilityAnswer;
      after: CapabilityAnswer;
      activity?: {
        what: string;
        count: number;
        more: boolean;
        recent: I.AuditEvent[];
      };
    }[];
  }[];
  counts: {
    people: number;
    losing: number;
    gaining: number;
    keeping: number;
    unchanged: number;
  };
  activity: {
    days: number;
    unmapped: { capability: I.CapabilityId; title: string }[];
  };
  warning: string | null;
};
export type CapabilityTranslation = {
  changes: {
    scopeKind: B.ScopeKind4;
    scopeId: string;
    capability: string;
    allowed: boolean | null;
  }[];
  summary: string | null;
  explanation: string | null;
  check: RuleCheck;
  warning: string | null;
};
export type BoundaryRuleLabelInput = { name: string; description?: string };
export type BoundariesInputLabels = Record<string, BoundaryRuleLabelInput>;
export type Boundaries = {
  mode: "enforce" | "dry-run";
  deny: string[];
  allow: string[];
  labels: Record<string, { name: string; description: string }>;
};
export type BoundariesDraft = {
  mode: "enforce" | "dry-run";
  deny?: string[];
  allow?: string[];
  labels?: BoundariesInputLabels;
};
export type BoundaryReplayChange = {
  id: string;
  createdAt: string;
  kind: "computer" | "app";
  action: string;
  bot: string;
  page: string;
  element: { role: string; name: string } | null;
  command: string | null;
  file: string | null;
  initiator: { kind: string; id: string };
  was: "allowed" | "refused";
  would: "allowed" | "refused";
  rule: string | null;
  reason: string;
};
export type BoundaryTranslation = {
  rule: string;
  effect: "deny" | "allow";
  summary: string | null;
  explanation: string | null;
  compile: RuleCheck;
  warning: string | null;
};
