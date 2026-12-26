import { queryOptions } from "@tanstack/react-query";
import { replayBotGrants } from "@/lib/api/domains/bot-grants";
import { once } from "@/lib/api/every-page";
import type {
  BotGrantActionChange,
  BotGrantReplayChanges,
  BotGrantReplayedAction,
  BotGrantReplayReport,
} from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { type GrantSetCheck, grantSetCheckOf } from "./translate";

/** One action a change turns on or off, with what it does. */
export type ChangedAction = BotGrantActionChange;
/** An action the replay names, with how often the Bot called it and when it last did. */
export type ReplayedAction = BotGrantReplayedAction;
/** What the change would have meant for this Bot's own recent use of the app. */
export type AppGrantReplay = BotGrantReplayReport;

export type AppGrantPreview = {
  check: GrantSetCheck;
  warning: string | null;
  changes: BotGrantReplayChanges;
  report: AppGrantReplay | null;
};

export const appGrantKeys = {
  all: ["app-grants"] as const,
  replay: (agentId: string, app: string, grants: readonly string[]) =>
    ["app-grants", "replay", { agentId, app, grants }] as const,
};

/** What a set of actions would change for this Bot, replayed over its own recent calls. Writes nothing. */
export function appGrantsReplayQueryOptions(
  agentId: string,
  app: string,
  grants: readonly string[],
) {
  return queryOptions({
    queryKey: appGrantKeys.replay(agentId, app, grants),
    queryFn: async ({ signal }): Promise<AppGrantPreview> => {
      const preview = await replayBotGrants(
        organizationId(),
        agentId,
        { appId: app, grants: [...grants] },
        once(),
        {
          signal,
          fallback: "Couldn't test these actions against recent activity.",
        },
      );
      return { ...preview, check: grantSetCheckOf(preview.check) };
    },
    retry: false,
    // Not kept once the draft closes: the replay is computed against what the Bot holds now.
    gcTime: 0,
  });
}
