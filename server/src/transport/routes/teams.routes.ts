import { z } from "zod";
import {
  notAvailable,
  type OrgContext,
  orgFactory,
  problem,
  tagOp,
} from "../org";
import * as S from "../schemas";

const route = tagOp("Teams");
const membersPage = z.object({
  members: z.array(z.string()),
  nextCursor: z.string().nullable(),
});

const enterpriseOnly = (c: OrgContext) =>
  notAvailable(
    c,
    "Teams are available in the Team edition.",
    "enterprise_only",
    501,
  );
const teamNotFound = (c: OrgContext) =>
  problem(c, 404, "Team not found.", "team_not_found");

/** Org-scoped Teams routes (8 chained routes, enterprise 501/404 stub). */
export function createTeamsRoutes() {
  return orgFactory
    .createApp()
    .get("/teams", route.list("listTeams", S.teamsPageSchema), (c) =>
      c.json(
        {
          teams: [] as Array<z.infer<typeof S.teamSchema>>,
          canCreate: false as boolean,
          nextCursor: null as string | null,
        },
        200,
      ),
    )
    .post(
      "/teams",
      route("createTeam", 201, S.createTeamInputSchema, S.teamSchema),
      enterpriseOnly,
    )
    .get("/teams/:teamId", route("getTeam", S.teamSchema), teamNotFound)
    .patch(
      "/teams/:teamId",
      route("updateTeam", S.createTeamInputSchema, S.teamSchema),
      teamNotFound,
    )
    .delete("/teams/:teamId", route("deleteTeam", 204), teamNotFound)
    .get(
      "/teams/:teamId/members",
      route.list("listTeamMembers", membersPage),
      teamNotFound,
    )
    .put(
      "/teams/:teamId/members/:memberId",
      route("putTeamMember", S.teamSchema),
      teamNotFound,
    )
    .delete(
      "/teams/:teamId/members/:memberId",
      route("removeTeamMember", 204),
      teamNotFound,
    );
}

export type TeamsRoutes = ReturnType<typeof createTeamsRoutes>;
