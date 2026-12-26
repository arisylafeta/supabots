import {
  DEFAULT_ORGANIZATION_ID,
  orgFactory,
  problem,
  tagOp,
  toPersonRole,
} from "../org";

const route = tagOp("Organizations");

export interface MeOrgsRouteDeps {
  config: { edition?: string };
}

/** Top-level `/api/v2/people/me` routes (6 chained routes). */
export function createMeOrgsRoutes(deps: MeOrgsRouteDeps) {
  const noInv = (c: Parameters<typeof problem>[0]) =>
    problem(c, 404, "Invitation not found.", { code: "invitation_not_found" });

  return orgFactory
    .createApp()
    .get("/organizations", route("listOrganizations"), (c) => {
      const personal = deps.config.edition === "personal";
      return c.json(
        {
          organizations: [
            {
              id: DEFAULT_ORGANIZATION_ID,
              slug: DEFAULT_ORGANIZATION_ID,
              name: personal ? "Personal" : "Workspace",
              personal,
              role: toPersonRole(c.var.actor.role),
              active: true,
            },
          ],
          canCreate: false,
          nextCursor: null,
        },
        200,
      );
    })
    .post("/organizations", route("createOrganization", 201), (c) =>
      problem(
        c,
        403,
        "Creating additional organizations is not supported on this deployment.",
        { code: "organization_creation_disabled" },
      ),
    )
    .get("/invitations", route("listInvitations"), (c) =>
      c.json({ invitations: [], nextCursor: null }, 200),
    )
    .get("/invitations/:invitationId", route("getInvitation"), noInv)
    .post("/invitations/:invitationId/accept", route("acceptInvitation"), noInv)
    .post(
      "/invitations/:invitationId/decline",
      route("declineInvitation", 204),
      noInv,
    );
}

export type MeOrgsRoutes = ReturnType<typeof createMeOrgsRoutes>;
