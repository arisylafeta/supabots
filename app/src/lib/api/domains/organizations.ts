import * as H from "../hc-client";
import type * as M from "../models";
import type { ApiRequestOptions } from "../request";

const INV = "/invitations";
const MEM = "/members";
type OrgW = H.Wr<"organization", M.Organization>;

export const cancelOrganizationInvitation = H.d1(INV);
export const createOrganization = H.mb0<{ name: string; slug?: string }, OrgW>(
  "POST",
  "/organizations",
);
export const createOrganizationInvitation = H.p0<
  { email: string; role: M.AssignableRole },
  M.OrganizationInvitationResponse
>(INV);
export const listInvitations = H.mq0<H.Pg<"invitations", M.Invitation>>(INV);
export const listOrganizationInvitations =
  H.q0<H.Pg<"invitations", M.OrganizationInvitation>>(INV);
export const listOrganizationMembers =
  H.q0<H.Pg<"members", M.OrganizationMember>>(MEM);
export const listOrganizations = (
  params?: H.Cp,
  headers?: H.RequestHeaders,
  options?: ApiRequestOptions,
) =>
  H.hcReq<{
    organizations: M.Organization[];
    canCreate: boolean;
    nextCursor: string | null;
  }>("GET", H.meUrl("/organizations", params), { headers, options });
export const removeOrganizationMember = H.d1(MEM);
export const updateOrganization = H.k0<H.Wr<"name", string>, OrgW>("/profile");
export const updateOrganizationMember = H.k1<
  { role: "owner" | "admin" | "member" },
  H.Wr<"member", M.OrganizationMember>
>(MEM);
