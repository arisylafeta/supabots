import { queryOptions } from "@tanstack/react-query";
import { listTeams } from "@/lib/api/domains/enterprise";
import { everyPage } from "@/lib/api/every-page";
import type { Team } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";

/**
 * One team of the organization the person is working in: the API's `Team`. `role` is their own role
 * in it (null when they are not in it). `canManage`, `canMove` and `canDelete` are the server's
 * verdicts on whether they may rename it and add and remove its people, change the team it is
 * under, and delete it; the screens draw these and work none of them out. A team whose `source` is
 * `directory` takes its name and its people from the company's directory.
 */
export type TeamSummary = Team;

/** The organization's teams, and the server's verdict on whether this person may create one. */
export type TeamList = {
  /** In the order they were created. */
  teams: TeamSummary[];
  /**
   * Whether this person may create a team: the server's verdict, and read for nothing else. What
   * they may do to a team that exists is on the team.
   */
  canCreate: boolean;
};

/**
 * Rooted at `teams`, never at `organizations`: the query client keeps what is rooted there for every
 * organization (query-client.ts), and a team belongs to one. The organization's members are kept
 * here for the same reason.
 */
export const teamKeys = {
  all: ["teams"] as const,
  list: () => ["teams", "list"] as const,
  detail: (teamId: string) => ["teams", "detail", teamId] as const,
  members: (teamId: string) => ["teams", "members", teamId] as const,
  people: () => ["teams", "people"] as const,
};

const FALLBACK = "Couldn't load teams. Try again in a moment.";

/** The value a Bot's assignment carries for a team: `team:<id>`, beside a directory group's name. */
const TEAM_VALUE = "team:";

/** What a Bot is assigned to when it is assigned to this team. */
export function teamValue(teamId: string): string {
  return `${TEAM_VALUE}${teamId}`;
}

/** The team an assignment names, or null when it names a directory group or everybody. */
export function teamOfValue(value: string): string | null {
  return value.startsWith(TEAM_VALUE) ? value.slice(TEAM_VALUE.length) : null;
}

/** Every team of the organization, page by page to the end. */
export function teamListQueryOptions() {
  return queryOptions({
    queryKey: teamKeys.list(),
    queryFn: async ({ signal }): Promise<TeamList> => {
      let canCreate = false;
      const teams = await everyPage(async (cursor) => {
        const page = await listTeams(
          organizationId(),
          { limit: 100, ...(cursor ? { cursor } : {}) },
          { signal, fallback: FALLBACK },
        );
        canCreate = page.canCreate;
        return { items: page.teams, nextCursor: page.nextCursor };
      });
      return { teams, canCreate };
    },
  });
}
