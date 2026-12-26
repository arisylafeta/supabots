import { z } from "zod";
import * as C from "./common";

const { s, sn, so, sno, b, bo, n, sa, rec, wrapSchema: wr } = C;
const sao = sa.optional();
const memScope = z.enum(["user_global", "bot_private"]).optional();
const memKind = z.enum(["semantic", "procedural", "episodic"]).optional();
const goalSubSchema = z.object({
  source: z.enum([
    "manual",
    "slack",
    "github",
    "schedule",
    "connector",
    "webhook",
    "linear",
    "sentry",
    "pagerduty",
    "email",
  ]),
  eventType: s,
});

/** Work DTO schemas: Conversations, Memory, Routines, Goals, Tasks, Deliveries, Notifications. */
export const conversationSchema = z.object({
  id: s,
  name: s,
  botIds: sa,
  threadId: s,
  active: b,
  lastMessageAt: sn,
  lastMessageBotId: sno,
  kind: so,
});
export const conversationWrapSchema = wr("conversation", conversationSchema);
export const createConversationInputSchema = z.object({
  name: so,
  botIds: sao,
  botId: so,
  kind: z.enum(["direct", "group"]).optional(),
  personIds: sao,
  firstMessage: so,
});
export const updateConversationInputSchema = z.object({
  name: so,
  botIds: sao,
  active: bo,
});
export const routeConversationInputSchema = z.object({
  text: s.min(1),
  conversationId: so,
});
export const routeConversationResSchema = z.object({
  botId: s,
  name: s,
  reason: s,
  fallback: b,
  viaMention: b,
  undecided: bo,
});
export const memorySchema = z.object({
  id: s,
  content: s,
  provenance: s,
  sourceId: sn,
  enabled: b,
  reviewState: s,
  formedBy: s,
  formedByBotId: sn,
  sourceApp: sn,
  sourceRef: sno,
  sourceLink: sn,
  observedAt: sn,
  scope: so,
  kind: so,
  pinned: bo,
  supersededBy: sno,
  isActive: bo,
  ...C.ts,
});
export const createMemoryInputSchema = z.object({
  content: s.min(1),
  scope: memScope,
  kind: memKind,
  pinned: bo,
  botId: so,
});
export const updateMemoryInputSchema = z.object({
  content: s.min(1).optional(),
  enabled: bo,
  scope: memScope,
  kind: memKind,
  pinned: bo,
  reviewState: z.enum(["unreviewed", "confirmed", "edited"]).optional(),
});
export const memorySourceSchema = z.object({
  id: s,
  botId: s,
  toolRef: s,
  title: s,
  args: rec,
  enabled: b,
  syncStatus: s,
  syncError: sn,
  lastSyncAt: sn,
  nextSyncAt: s,
  ...C.ts,
});
export const createMemorySourceInputSchema = z.object({
  botId: s.min(1),
  toolRef: s.min(1),
  title: s.min(1),
  args: rec.optional(),
});
export const updateMemorySourceInputSchema = z.object({ enabled: b });
export const syncMemorySourceResponseSchema = z.object({
  imported: n,
  source: memorySourceSchema,
});
export const memorySourceToolSchema = z.object({
  ref: s,
  title: s,
  description: s,
  inputSchema: rec,
});
export const routineSchema = z.object({
  id: s,
  botId: s,
  schedule: s,
  cron: s,
  timezone: s,
  instruction: s,
  title: sn,
  conversation: z.object({ id: s, name: sn, title: sn, gone: b }),
  enabled: b,
  nextRunAt: s,
  lastRun: z.object({ status: sn, at: sn }).nullable(),
  goalId: sn,
  createdAt: s,
});
export const routineResponseSchema = wr("routine", routineSchema);
export const createRoutineInputSchema = z.object({
  botId: s.min(1),
  conversationId: s.min(1),
  cron: s.min(1),
  instruction: s.min(1),
  timezone: so,
  title: so,
  goalId: so,
});
export const updateRoutineInputSchema = z.object({
  cron: so,
  instruction: so,
  timezone: so,
  title: sno,
  enabled: bo,
});
export const routineRunSchema = z.object({
  id: s,
  status: s,
  startedAt: s,
  finishedAt: sn,
  error: sn,
  source: z.enum(["schedule", "run_now", "trigger"]),
});
export const runRoutineResSchema = z.object({ runId: s, status: s });
export const goalSchema = z.object({
  id: s,
  botId: s,
  conversationId: s,
  threadId: s,
  title: s,
  instruction: s,
  successCriteria: s,
  status: s,
  progress: s,
  lastResult: sn,
  subscriptions: z.array(goalSubSchema),
  recurring: b,
  endsWhenMet: b,
  ...C.ts,
  completedAt: sn,
});
export const goalResponseSchema = z.object({
  goal: goalSchema,
  sharedApps: C.sharedAppsAfterChangeSchema.optional(),
});
export const createGoalInputSchema = z.object({
  botId: s.min(1),
  conversationId: s.min(1),
  title: s.min(1),
  instruction: s.min(1),
  successCriteria: so,
  subscriptions: z.array(goalSubSchema).optional(),
  recurring: bo,
  endsWhenMet: bo,
});
export const updateGoalInputSchema = createGoalInputSchema.partial();
export const goalRunSchema = z.object({
  id: s,
  status: s,
  replyText: sn,
  error: sn,
  waiting: z
    .object({ kind: s, requestId: so })
    .catchall(z.unknown())
    .nullable(),
  startedAt: sn,
  finishedAt: sn,
  createdAt: s,
});
export const runGoalResSchema = z.object({
  eventId: s,
  duplicate: b,
  runIds: sa,
});
export const taskSchema = z.object({
  id: s,
  botId: s,
  conversationId: s,
  threadId: sn,
  title: s,
  why: sn,
  origin: s,
  suggestionId: sn,
  sourceApp: sn,
  sourceLink: sn,
  originConversationId: sn,
  status: s,
  failure: sn,
  failedAt: sn,
  next: sn,
  resolvedAt: sn,
  ...C.ts,
});
export const taskWrapSchema = wr("task", taskSchema);
export const deliverySchema = z.object({
  id: s,
  transport: C.transportEnum,
  kind: z.enum(["reply", "question", "approval", "attention"]),
  state: s,
  error: sn,
  conversationId: s,
  botId: s,
  createdAt: s,
});
export const destinationSchema = z.object({
  id: s,
  transport: z.enum(["slack", "teams", "sms"]),
  conversationId: s,
  botId: s,
  address: s,
  optedOutAt: sn,
  createdAt: s,
});
export const startChatLinkInputSchema = z.object({
  conversationId: s.min(1),
  botId: s.min(1),
  transport: z.enum(["slack", "teams"]).optional(),
});
export const startSmsInputSchema = z.object({
  conversationId: s.min(1),
  botId: s.min(1),
  phoneNumber: s.min(1),
});
export const confirmSmsInputSchema = z.object({
  challengeId: s.min(1),
  code: s.min(1),
});
export const linkChatResSchema = z.object({
  code: s,
  command: so,
  expiresAt: s,
});
export const verifyPhoneResSchema = z.object({
  verificationId: s,
  expiresAt: s,
});
export const deviceSchema = z.object({
  id: s,
  platform: z.enum(["ios", "android"]),
  createdAt: s,
});
export const registerDeviceInputSchema = z.object({
  token: s.min(1),
  platform: s.min(1),
  projectId: so,
});
export const transportOptionSchema = z.object({
  id: C.transportEnum,
  title: s,
});
export const notificationSettingsSchema = z.object({
  routing: z.record(s, z.union([z.literal("all"), sa])),
});
export const botNotificationSettingsSchema = z.object({
  botId: s,
  notify: C.notifyEnum,
});
export const updateBotNotificationInputSchema = z.object({
  notify: C.notifyEnum,
});
