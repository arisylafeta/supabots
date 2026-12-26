import {
  mutationOptions,
  type QueryClient,
  queryOptions,
} from "@tanstack/react-query";
import { agentKeys } from "@/lib/agents/queries";
import {
  answerTeamBotConsent,
  assignTeamBot,
  clearTeamBotConsents,
  listTeamBots,
  publishTeamBot,
  unassignTeamBot,
  unpublishTeamBot,
} from "@/lib/api/domains/enterprise";
import { allPages, invMut, once } from "@/lib/api/every-page";
import type {
  TeamBotAudience,
  TeamBotConsentAnswerDecision,
  TeamBot as TeamBotModel,
} from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { sharedUseKeys } from "@/lib/plugins/shared-use";

/**
 * A published Team Bot as this person sees it: the API's `TeamBot`. Who it reaches (`people`,
 * `groups`, `assignedGroups`) is there only for its owner and admins.
 */
export type TeamBot = TeamBotModel;
export const teamBotKeys = { all: ["team-bots"] as const };

export const teamBotsQueryOptions = () =>
  queryOptions({
    queryKey: teamBotKeys.all,
    queryFn: (): Promise<TeamBot[]> =>
      allPages("teamBots", (p) =>
        listTeamBots(organizationId(), p, {
          fallback: "Team Bots could not be loaded.",
        }),
      ),
  });

/** Where a teammate starts a private chat with a Team Bot; what "Copy link" copies. */
export const teamBotLink = (botId: string, origin = window.location.origin) =>
  `${origin}/channel/new?agent=${encodeURIComponent(botId)}`;

/** Any change to who can see a Bot changes the roster too. */
const REFRESH = [teamBotKeys.all, agentKeys.all] as const;

export const publishTeamBotMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    /* Publishing can widen who reaches a shared app, so the request inbox may now hold a
     * fresh one (or SharedAppNotice's own query may need to drop a request it just resolved). */
    [...REFRESH, sharedUseKeys.requests()],
    async ({
      botId,
      ...publication
    }: {
      botId: string;
      audience: TeamBotAudience;
      emails: string[];
      /** Directory groups a Bot was published to before there were teams, kept as they are. */
      groups: string[];
      /** The teams to publish to, by each team's id. */
      teams: string[];
    }) => {
      await publishTeamBot(organizationId(), botId, publication, once(), {
        fallback: "The Bot could not be published.",
      });
    },
    "settled",
  );

export const unpublishTeamBotMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    REFRESH,
    async (botId: string) => {
      await unpublishTeamBot(organizationId(), botId, once(), {
        fallback: "The Bot could not be unpublished.",
      });
    },
    "settled",
  );

export const assignTeamBotMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    REFRESH,
    async (input: { botId: string; group: string; remove?: boolean }) => {
      await (input.remove ? unassignTeamBot : assignTeamBot)(
        organizationId(),
        input.botId,
        input.group,
        once(),
        { fallback: "The assignment could not be saved." },
      );
    },
    "settled",
  );

export type TeamBotConsentDecision = TeamBotConsentAnswerDecision;

export const teamBotConsentMutationOptions = () =>
  mutationOptions({
    mutationFn: async (input: {
      botId: string;
      serverId: string;
      decision: TeamBotConsentDecision;
    }) => {
      await answerTeamBotConsent(
        organizationId(),
        input.botId,
        { serverId: input.serverId, decision: input.decision },
        once(),
        { fallback: "Your answer could not be saved." },
      );
    },
  });

export const clearTeamBotConsentsMutationOptions = () =>
  mutationOptions({
    mutationFn: async () => {
      await clearTeamBotConsents(organizationId(), "me", once(), {
        fallback: "Your connector preferences could not be cleared.",
      });
    },
  });

/** Mirrors `TEAM_BOT_CONSENT_MARKER` in server/src/team-bots/team-bots.ts. */
export const TEAM_BOT_CONSENT_MARKER = "[team-bot-consent]";

/** A consent refusal's card data, or null for any other tool result. */
export function readTeamBotConsent(
  text: string | undefined,
): { botId: string; serverId: string; message: string } | null {
  if (!text?.startsWith(TEAM_BOT_CONSENT_MARKER)) return null;
  const rest = text.slice(TEAM_BOT_CONSENT_MARKER.length);
  const end = rest.indexOf("}");
  if (end < 0) return null;
  try {
    const parsed = JSON.parse(rest.slice(0, end + 1)) as {
      botId?: unknown;
      serverId?: unknown;
    };
    if (typeof parsed.botId !== "string" || typeof parsed.serverId !== "string")
      return null;
    return {
      botId: parsed.botId,
      serverId: parsed.serverId,
      message: rest.slice(end + 1).trim(),
    };
  } catch {
    return null;
  }
}
