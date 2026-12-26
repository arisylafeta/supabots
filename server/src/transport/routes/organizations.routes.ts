import type { AuditStore } from "../../audit/sink";
import {
  changePersonRole,
  listPeoplePage,
  type PeopleStore,
  setPersonAccess,
} from "../../people/store";
import * as O from "../org";

const route = O.tagOp("Organizations");

export interface OrganizationsRouteDeps {
  config: { edition?: string; singleUser?: boolean };
  peopleStore?: PeopleStore;
  auditStore?: AuditStore;
}

/** Org-scoped profile, members & invitations routes (7 chained routes). */
export function createOrganizationsRoutes(deps: OrganizationsRouteDeps) {
  const { config, peopleStore, auditStore } = deps;

  const mapMember = (
    p: {
      id: string;
      email: string;
      name?: string | null;
      image?: string | null;
      role?: string;
      lastSignedInAt?: string | null;
    },
    actorId: string,
  ) => ({
    id: p.id,
    email: p.email,
    name: p.name ?? null,
    image: p.image ?? null,
    role: O.toPersonRole(p.role ?? "member"),
    removable: p.id !== actorId,
    assignableRoles: ["admin", "member"],
    joinedAt: p.lastSignedInAt ?? O.EPOCH_ISO,
  });

  const singleUserPage = (actor: O.OrgEnv["Variables"]["actor"]) => ({
    members: [
      mapMember(
        { ...actor, image: null, lastSignedInAt: O.EPOCH_ISO },
        actor.id,
      ),
    ],
    nextCursor: null,
  });

  return O.orgFactory
    .createApp()
    .patch(
      "/profile",
      route("updateOrganization"),
      O.adminOnly("Only an admin can update organization profile."),
      async (c) => {
        const body = await O.readJsonObject(c);
        if (body?.name !== undefined && typeof body.name !== "string") {
          return O.problem(c, 400, "Organization name must be a string.");
        }
        const personal = config.edition === "personal";
        const customName =
          typeof body?.name === "string" && body.name.trim()
            ? body.name.trim()
            : null;
        return c.json(
          {
            organization: {
              id: O.DEFAULT_ORGANIZATION_ID,
              slug: O.DEFAULT_ORGANIZATION_ID,
              name: customName ?? (personal ? "Personal" : "Workspace"),
              personal,
              role: O.toPersonRole(c.var.actor.role),
              active: true,
            },
          },
          200,
        );
      },
    )
    .get("/members", route("listOrganizationMembers"), async (c) => {
      const denied = O.requireOrgAdmin(c);
      if (denied)
        return config.singleUser
          ? c.json(singleUserPage(c.var.actor), 200)
          : denied;
      if (!peopleStore) {
        return config.singleUser
          ? c.json(singleUserPage(c.var.actor), 200)
          : O.problem(c, 503, "People are not available.");
      }
      const res = await listPeoplePage(peopleStore, new URL(c.req.url));
      return res.ok
        ? c.json(
            {
              members: res.page.people.map((p) => mapMember(p, c.var.actor.id)),
              nextCursor: res.page.nextCursor ?? null,
            },
            200,
          )
        : O.problem(c, res.status, res.error);
    })
    .patch(
      "/members/:personId",
      route("updateOrganizationMember"),
      O.adminOnly(),
      async (c) => {
        const body = await O.readJsonObject(c);
        if (typeof body?.role !== "string")
          return O.problem(c, 400, "Send a role to assign.");
        const v1Role =
          body.role === "admin" || body.role === "owner" ? "admin" : "user";
        const res = await changePersonRole(
          peopleStore,
          auditStore,
          c.var.actor.id,
          c.req.param("personId"),
          v1Role,
        );
        return res.ok
          ? c.json({ member: mapMember(res.person, c.var.actor.id) }, 200)
          : O.problem(c, res.status, res.error);
      },
    )
    .delete(
      "/members/:personId",
      route("removeOrganizationMember", 204),
      O.adminOnly(),
      async (c) => {
        const res = await setPersonAccess(
          peopleStore,
          auditStore,
          c.var.actor.id,
          c.req.param("personId"),
          true,
        );
        return res.ok ? c.body(null, 204) : O.problem(c, res.status, res.error);
      },
    )
    .get("/invitations", route("listOrganizationInvitations"), (c) =>
      c.json({ invitations: [], nextCursor: null }, 200),
    )
    .post("/invitations", route("createOrganizationInvitation", 201), (c) =>
      O.problem(
        c,
        501,
        "Organization invitations are not enabled on this deployment.",
        {
          code: "invitations_unavailable",
        },
      ),
    )
    .delete(
      "/invitations/:invitationId",
      route("cancelOrganizationInvitation", 204),
      (c) =>
        O.problem(c, 404, "Invitation not found.", {
          code: "invitation_not_found",
        }),
    );
}

export type OrganizationsRoutes = ReturnType<typeof createOrganizationsRoutes>;
