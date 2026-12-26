import type { TasksRoutes } from "@server-routes/tasks.routes";
import * as H from "../hc-client";
import type * as M from "../models";
import type { ApiRequestOptions } from "../request";

const T = H.hcFactory((b, i) => H.hc<TasksRoutes>(b, i));
const CI = "/check-ins";
const CII = "/check-in-items";
const R = "/routines";

export const listTasks = T.q0((c, query) => c.tasks.$get({ query }));
export const getTask = T.g1((c, taskId) =>
  c.tasks[":taskId"].$get({ param: { taskId } }),
);
export const listTaskTurns = T.asQ1<H.Pg<"turns", M.TaskTurn>>(
  (c, taskId, query) =>
    c.tasks[":taskId"].turns.$get({ param: { taskId }, query }),
);
export const resolveTask = T.a1((c, taskId, o) =>
  c.tasks[":taskId"].resolve.$post({ param: { taskId } }, o),
);
export const reopenTask = T.a1((c, taskId, o) =>
  c.tasks[":taskId"].reopen.$post({ param: { taskId } }, o),
);
export const retryTask = T.a1((c, taskId, o) =>
  c.tasks[":taskId"].retry.$post({ param: { taskId } }, o),
);
export const stopTask = T.asA1<M.TaskResponse>((c, taskId, o) =>
  c.tasks[":taskId"].stop.$post({ param: { taskId } }, o),
);

export const cancelFollowUp = H.x2<{ readonly cancelled: true }>(
  "/bots",
  "/follow-ups",
  "/cancel",
);
export const createCheckIn = (
  org: string,
  body: M.CreateCheckInRequest,
  headers: H.RequestHeaders,
  params?: { refuseExisting?: boolean },
  options?: ApiRequestOptions,
) =>
  H.hcReq<H.Wr<"checkIn", M.CheckIn>>("POST", H.orgUrl(org, CI, params), {
    body,
    headers,
    options,
  });
export const createRoutine = H.p0<
  M.CreateRoutineRequest,
  H.Wr<"routine", M.Routine>
>(R);
export const deleteCheckIn = H.d1(CI);
export const deleteRoutine = H.d1(R);
export const dismissCheckInItem = H.x1<H.Wr<"checkInItem", M.CheckInItem>>(
  CII,
  "/dismiss",
);
export const listCheckInItems = H.q0<H.Pg<"checkInItems", M.CheckInItem>>(CII);
export const listCheckIns = H.q0<M.CheckInPage>(CI);
export const listRoutineRuns = H.q1<M.RoutineRunPage>(R, "/runs");
export const listRoutines = H.q0<M.RoutinePage>(R);
export const pauseRoutine = H.x1<H.Wr<"enabled", boolean>>(R, "/pause");
export const resumeRoutine = H.x1<H.Wr<"enabled", boolean>>(R, "/resume");
export const runCheckIn = H.x1<M.CheckInRunAnswer>(CI, "/run");
export const runRoutine = H.x1<{ accepted: true; runId: string }>(R, "/run");
export const startCheckInItem = H.x1<{
  checkInItem: M.CheckInItem;
  task: { id: string; conversationId: string };
}>(CII, "/start");
export const updateCheckIn = H.k1<
  M.UpdateCheckInRequest,
  H.Wr<"checkIn", M.CheckIn>
>(CI);
export const updateRoutine = H.k1<
  M.UpdateRoutineRequest,
  H.Wr<"routine", M.Routine>
>(R);
