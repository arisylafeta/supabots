import * as H from "../hc-client";
import type * as M from "../models";
import type { ApiRequestOptions } from "../request";

const CI = "/check-ins";
const CII = "/check-in-items";
const R = "/routines";
const T = "/tasks";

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
export const getTask = H.g1<M.TaskResponse>(T);
export const listCheckInItems = H.q0<H.Pg<"checkInItems", M.CheckInItem>>(CII);
export const listCheckIns = H.q0<M.CheckInPage>(CI);
export const listRoutineRuns = H.q1<M.RoutineRunPage>(R, "/runs");
export const listRoutines = H.q0<M.RoutinePage>(R);
export const listTasks = H.q0<H.Pg<"tasks", M.Task>>(T);
export const listTaskTurns = H.q1<H.Pg<"turns", M.TaskTurn>>(T, "/turns");
export const pauseRoutine = H.x1<H.Wr<"enabled", boolean>>(R, "/pause");
export const reopenTask = H.x1<M.TaskResponse>(T, "/reopen");
export const resolveTask = H.x1<M.TaskResponse>(T, "/resolve");
export const resumeRoutine = H.x1<H.Wr<"enabled", boolean>>(R, "/resume");
export const retryTask = H.x1<M.TaskResponse>(T, "/retry");
export const runCheckIn = H.x1<M.CheckInRunAnswer>(CI, "/run");
export const runRoutine = H.x1<{ accepted: true; runId: string }>(R, "/run");
export const startCheckInItem = H.x1<{
  checkInItem: M.CheckInItem;
  task: { id: string; conversationId: string };
}>(CII, "/start");
export const stopTask = H.x1<M.TaskResponse>(T, "/stop");
export const updateCheckIn = H.k1<
  M.UpdateCheckInRequest,
  H.Wr<"checkIn", M.CheckIn>
>(CI);
export const updateRoutine = H.k1<
  M.UpdateRoutineRequest,
  H.Wr<"routine", M.Routine>
>(R);
