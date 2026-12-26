import type { QueryClient } from "@tanstack/react-query";
import { replaceAppTeamGrants } from "@/lib/api/domains/bot-grants";
import { replaceSkillTeamGrants } from "@/lib/api/domains/skills";
import { invMut, once } from "@/lib/api/every-page";
import { organizationId } from "@/lib/api/request";
import { type TeamGrants, teamGrantKeys } from "./queries";

const FALLBACK = "Couldn't save the teams it's given to. Try again.";

/** Grant an app to exactly these teams, taking it from any team left out. */
export const replaceAppTeamGrantsMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [teamGrantKeys.all],
    async (v: { appId: string; teams: TeamGrants }): Promise<TeamGrants> =>
      (
        await replaceAppTeamGrants(
          organizationId(),
          v.appId,
          { teams: v.teams },
          once(),
          { fallback: FALLBACK },
        )
      ).teams,
  );

/** Grant a skill to exactly these teams, taking it from any team left out. */
export const replaceSkillTeamGrantsMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [teamGrantKeys.all],
    async (v: { skillId: string; teams: TeamGrants }): Promise<TeamGrants> =>
      (
        await replaceSkillTeamGrants(
          organizationId(),
          v.skillId,
          { teams: v.teams },
          once(),
          { fallback: FALLBACK },
        )
      ).teams,
  );
