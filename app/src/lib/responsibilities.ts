import {
  mutationOptions,
  type QueryClient,
  queryOptions,
} from "@tanstack/react-query";
import {
  completeGoal,
  createGithubEventSource,
  createGoal,
  createGoalTrigger,
  deleteGithubEventSource,
  deleteGoal,
  deleteGoalTrigger,
  disableGoalTrigger,
  enableGoalTrigger,
  getGoalTriggerSecret,
  listGithubEventSources,
  listGoalRuns,
  listGoals,
  listGoalTriggers,
  pauseGoal,
  replaceGoalTriggerSecret,
  resumeGoal,
  runGoal,
  updateGoal,
} from "@/lib/api/domains/goals";
import { allPages, invMut, once } from "@/lib/api/every-page";
import type {
  CreateGoalRequest,
  GithubEventSource,
  Goal,
  GoalRun,
  GoalTrigger,
  GoalTriggerConfig,
  GoalTriggerKind,
  UpdateGoalRequest,
} from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { sharedUseKeys } from "@/lib/plugins/shared-use";
import { ROUTINES_REFETCH_MS, routineKeys } from "@/lib/routines/queries";

export type ResponsibilityRecord = Goal;
export type ResponsibilityRunRecord = GoalRun;
export type GithubBindingRecord = GithubEventSource;
export type TriggerKind = GoalTriggerKind;
export type TriggerConfig = GoalTriggerConfig;
export type TriggerRecord = GoalTrigger;
type TriggerRef = Pick<TriggerRecord, "id" | "goalId">;

export const responsibilityKeys = {
  all: ["responsibilities"] as const,
  runs: (id: string) => ["responsibilities", id, "runs"] as const,
  bindings: ["responsibilities", "github-bindings"] as const,
  triggers: (id: string) => ["responsibilities", id, "triggers"] as const,
};

export const responsibilitiesQueryOptions = () =>
  queryOptions({
    queryKey: responsibilityKeys.all,
    queryFn: async ({ signal }): Promise<ResponsibilityRecord[]> =>
      (
        await allPages("goals", (p) =>
          listGoals(organizationId(), p, {
            signal,
            fallback: "Couldn't load your goals. Try again in a moment.",
          }),
        )
      ).sort((a, b) =>
        a.updatedAt === b.updatedAt ? 0 : a.updatedAt < b.updatedAt ? 1 : -1,
      ),
    refetchInterval: ROUTINES_REFETCH_MS,
  });

export const responsibilityRunsQueryOptions = (id: string) =>
  queryOptions({
    queryKey: responsibilityKeys.runs(id),
    queryFn: ({ signal }): Promise<ResponsibilityRunRecord[]> =>
      allPages("runs", (p) =>
        listGoalRuns(organizationId(), id, p, {
          signal,
          fallback: "Couldn't load this goal's runs. Try again in a moment.",
        }),
      ),
    refetchInterval: 10_000,
  });

export const githubBindingsQueryOptions = () =>
  queryOptions({
    queryKey: responsibilityKeys.bindings,
    queryFn: ({ signal }): Promise<GithubBindingRecord[]> =>
      allPages("githubEventSources", (p) =>
        listGithubEventSources(organizationId(), p, {
          signal,
          fallback: "Could not load GitHub event sources",
        }),
      ),
  });

export const createResponsibility = async (
  input: CreateGoalRequest,
): Promise<ResponsibilityRecord> =>
  (
    await createGoal(organizationId(), input, once(), {
      fallback: "Couldn't save the goal. Try again.",
    })
  ).goal;

export const updateResponsibility = (id: string, patch: UpdateGoalRequest) =>
  updateGoal(organizationId(), id, patch, once(), {
    fallback: "Couldn't save your changes to the goal. Try again.",
  });

export const GOAL_ACTION_FALLBACK = {
  pause: "Couldn't pause the goal. Try again.",
  resume: "Couldn't resume the goal. Try again.",
  complete: "Couldn't complete the goal. Try again.",
  run: "Couldn't start the goal. Try again.",
} as const;
const GOAL_ACTIONS = {
  pause: pauseGoal,
  resume: resumeGoal,
  complete: completeGoal,
  run: runGoal,
} as const;

export async function responsibilityAction(
  id: string,
  action: keyof typeof GOAL_ACTION_FALLBACK,
): Promise<void> {
  await GOAL_ACTIONS[action](organizationId(), id, once(), {
    fallback: GOAL_ACTION_FALLBACK[action],
  });
}

export const deleteResponsibility = (id: string) =>
  deleteGoal(organizationId(), id, once(), {
    fallback: "Couldn't delete the goal. Try again.",
  });

export const createGithubBinding = async (
  repository: string,
  secret: string,
): Promise<GithubBindingRecord> =>
  (
    await createGithubEventSource(
      organizationId(),
      { repository, secret },
      once(),
      { fallback: "Could not connect GitHub events" },
    )
  ).githubEventSource;

export const removeGithubBinding = (id: string) =>
  deleteGithubEventSource(organizationId(), id, once(), {
    fallback: "Could not disconnect GitHub events",
  });

export const triggersQueryOptions = (id: string) =>
  queryOptions({
    queryKey: responsibilityKeys.triggers(id),
    queryFn: ({ signal }): Promise<TriggerRecord[]> =>
      allPages("triggers", (p) =>
        listGoalTriggers(organizationId(), id, p, {
          signal,
          fallback: "Could not load triggers",
        }),
      ),
  });

export const createTrigger = (
  goalId: string,
  input: { config: TriggerConfig; secret?: string },
): Promise<{ trigger: TriggerRecord; secret: string | null }> =>
  createGoalTrigger(organizationId(), goalId, input, once(), {
    fallback: "Could not add the trigger",
  });

export const setTriggerSecret = (
  trigger: TriggerRef,
  secret?: string,
): Promise<{ trigger: TriggerRecord; secret: string | null }> =>
  replaceGoalTriggerSecret(
    organizationId(),
    trigger.goalId,
    trigger.id,
    once(),
    secret ? { secret } : {},
    { fallback: "Could not change the trigger secret" },
  );

export const revealTriggerSecret = async (
  trigger: TriggerRef,
): Promise<string | null> =>
  (
    await getGoalTriggerSecret(organizationId(), trigger.goalId, trigger.id, {
      fallback: "Could not read the trigger secret",
    })
  ).secret;

export const removeTrigger = (trigger: TriggerRef) =>
  deleteGoalTrigger(organizationId(), trigger.goalId, trigger.id, once(), {
    fallback: "Could not remove the trigger",
  });

export const setTriggerEnabled = (trigger: TriggerRef, enabled: boolean) =>
  (enabled ? enableGoalTrigger : disableGoalTrigger)(
    organizationId(),
    trigger.goalId,
    trigger.id,
    once(),
    { fallback: "Could not change the trigger" },
  );

const settleTriggers = (qc: QueryClient, id: string) =>
  qc.invalidateQueries({ queryKey: responsibilityKeys.triggers(id) });

export const createGithubBindingMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [responsibilityKeys.bindings],
    ({ repository, secret }: { repository: string; secret: string }) =>
      createGithubBinding(repository, secret),
    "settled",
  );

export const removeGithubBindingMutationOptions = (qc: QueryClient) =>
  invMut(qc, [responsibilityKeys.bindings], removeGithubBinding, "settled");

export const updateResponsibilityMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [responsibilityKeys.all],
    ({
      id,
      patch,
    }: {
      id: string;
      patch: { title: string; instruction: string; successCriteria: string };
    }) => updateResponsibility(id, patch),
  );

export const responsibilityActionMutationOptions = (qc: QueryClient) =>
  mutationOptions({
    mutationFn: ({
      id,
      action,
    }: {
      id: string;
      action: "pause" | "resume" | "complete" | "run";
    }) => responsibilityAction(id, action),
    onSuccess: (_data, { action }) => {
      const goals = qc.invalidateQueries({ queryKey: responsibilityKeys.all });
      return action !== "complete"
        ? goals
        : Promise.all([
            goals,
            qc.invalidateQueries({ queryKey: routineKeys.all }),
          ]);
    },
  });

export const deleteResponsibilityMutationKey = [
  ...responsibilityKeys.all,
  "delete",
] as const;

export const deleteResponsibilityMutationOptions = (qc: QueryClient) =>
  mutationOptions({
    mutationKey: deleteResponsibilityMutationKey,
    mutationFn: (id: string) => deleteResponsibility(id),
    onSuccess: (_result, id) => {
      qc.removeQueries({ queryKey: responsibilityKeys.runs(id) });
      qc.removeQueries({ queryKey: responsibilityKeys.triggers(id) });
      return Promise.all([
        qc.invalidateQueries({
          queryKey: responsibilityKeys.all,
          predicate: (query) => query.queryKey[1] !== id,
        }),
        qc.invalidateQueries({ queryKey: routineKeys.all }),
      ]);
    },
  });

export const createTriggerMutationOptions = (qc: QueryClient) =>
  mutationOptions({
    mutationFn: ({
      responsibilityId,
      input,
    }: {
      responsibilityId: string;
      input: { config: TriggerConfig; secret?: string };
    }) => createTrigger(responsibilityId, input),
    onSuccess: async (_created, { responsibilityId }) => {
      await settleTriggers(qc, responsibilityId);
      await qc.invalidateQueries({ queryKey: sharedUseKeys.requests() });
    },
  });

export const revealTriggerSecretMutationOptions = () =>
  mutationOptions({ mutationFn: revealTriggerSecret });

export const setTriggerSecretMutationOptions = (qc: QueryClient) =>
  mutationOptions({
    mutationFn: ({
      trigger,
      secret,
    }: {
      trigger: TriggerRef;
      secret?: string;
    }) => setTriggerSecret(trigger, secret),
    onSuccess: (_result, { trigger }) => settleTriggers(qc, trigger.goalId),
  });

export const removeTriggerMutationOptions = (qc: QueryClient) =>
  mutationOptions({
    mutationFn: (trigger: TriggerRef) => removeTrigger(trigger),
    onSuccess: (_result, trigger) => settleTriggers(qc, trigger.goalId),
  });

export const setTriggerEnabledMutationOptions = (qc: QueryClient) =>
  mutationOptions({
    mutationFn: ({
      trigger,
      enabled,
    }: {
      trigger: TriggerRef;
      enabled: boolean;
    }) => setTriggerEnabled(trigger, enabled),
    onSuccess: (_result, { trigger }) => settleTriggers(qc, trigger.goalId),
  });
