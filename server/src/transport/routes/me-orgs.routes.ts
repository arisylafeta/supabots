import { z } from "zod";
import * as O from "../org";
import * as S from "../schemas";

const route = O.tagOp("Organizations");
const invitationSchema = z.object({
  id: S.s,
  email: S.s,
  role: S.s,
  organizationId: S.s,
});
const invitationsPage = S.pageSchema("invitations", invitationSchema);

export interface MeOrgsRouteDeps {
  config: { edition?: string };
}

/** Top-level `/api/v2/people/me` routes (6 chained routes). */
export function createMeOrgsRoutes(deps: MeOrgsRouteDeps) {
  const noInv = (c: O.OrgContext) =>
    O.notFound(c, "Invitation not found.", "invitation_not_found");

  return O.orgFactory
    .createApp()
    .get(
      "/organizations",
      route.list("listOrganizations", S.organizationsPageSchema),
      (c) => {
        const personal = deps.config.edition === "personal";
        return c.json(
          {
            organizations: [
              {
                id: O.DEFAULT_ORGANIZATION_ID,
                slug: O.DEFAULT_ORGANIZATION_ID,
                name: personal ? "Personal" : "Workspace",
                personal,
                role: O.toPersonRole(c.var.actor.role) as string,
                active: true as boolean,
              },
            ],
            canCreate: false as boolean,
            nextCursor: null as string | null,
          },
          200,
        );
      },
    )
    .post(
      "/organizations",
      route(
        "createOrganization",
        201,
        S.createOrgInputSchema,
        S.wrapSchema("organization", S.organizationSchema),
      ),
      (c) =>
        O.problem(
          c,
          403,
          "Creating additional organizations is not supported on this deployment.",
          "organization_creation_disabled",
        ),
    )
    .get("/invitations", route.list("listInvitations", invitationsPage), (c) =>
      O.page(c, "invitations", [] as Array<z.infer<typeof invitationSchema>>),
    )
    .get(
      "/invitations/:invitationId",
      route("getInvitation", invitationSchema),
      noInv,
    )
    .post(
      "/invitations/:invitationId/accept",
      route("acceptInvitation", invitationSchema),
      noInv,
    )
    .post(
      "/invitations/:invitationId/decline",
      route("declineInvitation", 204),
      noInv,
    );
}

export type MeOrgsRoutes = ReturnType<typeof createMeOrgsRoutes>;
