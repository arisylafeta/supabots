import {
  notAvailable,
  type OrgContext,
  orgFactory,
  problem,
  tagOp,
} from "../org";

const route = tagOp("Teams");

const enterpriseOnly = (c: OrgContext) =>
  notAvailable(
    c,
    "Teams are available in the Team edition.",
    "enterprise_only",
    501,
  );
const teamNotFound = (c: OrgContext) =>
  problem(c, 404, "Team not found.", { code: "team_not_found" });

/** Org-scoped Teams routes (8 chained routes, enterprise 501/404 stub). */
export function createTeamsRoutes() {
  return orgFactory
    .createApp()
    .get("/teams", route("listTeams"), (c) =>
      c.json({ teams: [], canCreate: false, nextCursor: null }, 200),
    )
    .post("/teams", route("createTeam", 201), enterpriseOnly)
    .get("/teams/:teamId", route("getTeam"), teamNotFound)
    .patch("/teams/:teamId", route("updateTeam"), teamNotFound)
    .delete("/teams/:teamId", route("deleteTeam", 204), teamNotFound)
    .get("/teams/:teamId/members", route("listTeamMembers"), teamNotFound)
    .put(
      "/teams/:teamId/members/:memberId",
      route("putTeamMember"),
      teamNotFound,
    )
    .delete(
      "/teams/:teamId/members/:memberId",
      route("removeTeamMember", 204),
      teamNotFound,
    );
}

export type TeamsRoutes = ReturnType<typeof createTeamsRoutes>;
