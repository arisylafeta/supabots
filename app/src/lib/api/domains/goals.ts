import * as H from "../hc-client";
import type * as M from "../models";

const G = "/goals";
const T = "/triggers";
const GH = "/github-event-sources";
type GoalOut = { goal: M.Goal; sharedApps?: M.SharedAppsAfterChange };

export const completeGoal = H.x1<GoalOut>(G, "/complete");
export const createGithubEventSource = H.p0<
  { repository: string; secret: string },
  H.Wr<"githubEventSource", M.GithubEventSource>
>(GH);
export const createGoal = H.p0<M.CreateGoalRequest, GoalOut>(G);
export const createGoalTrigger = H.p1<
  { config: M.GoalTriggerConfig; secret?: string },
  M.GoalTriggerWithSecret
>(G, T);
export const deleteGithubEventSource = H.d1(GH);
export const deleteGoal = H.d1(G);
export const deleteGoalTrigger = H.d2(G, T);
export const disableGoalTrigger = H.x2<M.GoalTriggerResponse>(G, T, "/disable");
export const enableGoalTrigger = H.x2<M.GoalTriggerResponse>(G, T, "/enable");
export const getGoalTriggerSecret = H.g2<{ secret: string | null }>(
  G,
  T,
  "/secret",
);
export const listGithubEventSources =
  H.q0<H.Pg<"githubEventSources", M.GithubEventSource>>(GH);
export const listGoalRuns = H.q1<H.Pg<"runs", M.GoalRun>>(G, "/runs");
export const listGoals = H.q0<M.GoalPage>(G);
export const listGoalTriggers = H.q1<H.Pg<"triggers", M.GoalTrigger>>(G, T);
export const pauseGoal = H.x1<GoalOut>(G, "/pause");
export const replaceGoalTriggerSecret = H.o2<
  { secret?: string },
  M.GoalTriggerWithSecret
>("POST", G, T, "/replace-secret");
export const resumeGoal = H.x1<GoalOut>(G, "/resume");
export const runGoal = H.x1<{
  eventId: string;
  duplicate: boolean;
  runIds: string[];
}>(G, "/run");
export const updateGoal = H.k1<M.UpdateGoalRequest, GoalOut>(G);
