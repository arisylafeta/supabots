import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import {
  cancelOrganizationInvitation,
  createOrganization,
  createOrganizationInvitation,
  removeOrganizationMember,
  updateOrganization,
  updateOrganizationMember,
} from "@/lib/api/domains/organizations";
import { invMut, once } from "@/lib/api/every-page";
import type {
  AssignableRole,
  OrganizationInvitationResponse,
} from "@/lib/api/models";
import type { KnownRole } from "@/lib/auth/roles";
import { currentOrganizationId, setCurrentOrganization } from "./current";
import {
  type OrganizationMemberSummary,
  type OrganizationSummary,
  type OwnOrganizations,
  organizationKeys,
  workIn,
} from "./queries";

/** Everything read about organizations is read again: the list, members and invitations alike. */
const invalidateOrganizations = (qc: QueryClient) =>
  qc.invalidateQueries({ queryKey: organizationKeys.all });
const orgMut = <V, R>(qc: QueryClient, fn: (v: V) => Promise<R>) =>
  invMut(qc, [organizationKeys.all], fn);

/**
 * Work in another of the person's organizations.
 *
 * The server moves the session first, and refuses an organization the person is not in. Then
 * `leave` runs (the caller takes the person home, so no screen of the organization being left is
 * drawn again for the new one), and only then does the app change over: everything it held for the
 * old organization is dropped (query-client.ts) and every screen is drawn again from the new one.
 */
export const switchOrganizationMutationOptions = (
  qc: QueryClient,
  leave: () => Promise<void> = async () => {},
) =>
  mutationOptions({
    mutationFn: workIn,
    onSuccess: async (_done, organizationId) => {
      await leave();
      setCurrentOrganization(organizationId);
      await invalidateOrganizations(qc);
    },
  });

/**
 * Create an organization, owned by the person who asked. A refusal is the server's own sentence.
 * The person keeps working where they were: switching to the new one is the caller's next step.
 */
export const createOrganizationMutationOptions = (qc: QueryClient) =>
  orgMut(
    qc,
    async (name: string): Promise<OrganizationSummary> =>
      (
        await createOrganization({ name }, once(), {
          fallback: "Couldn't create the organization. Try again.",
        })
      ).organization,
  );

/** Give an organization a new name. Only its owner and admins can; anybody else is refused in words. */
export const renameOrganizationMutationOptions = (qc: QueryClient) =>
  orgMut(
    qc,
    async (v: {
      organizationId: string;
      name: string;
    }): Promise<OrganizationSummary> =>
      (
        await updateOrganization(v.organizationId, { name: v.name }, once(), {
          fallback: "Couldn't rename the organization. Try again.",
        })
      ).organization,
  );

/**
 * Invite the person with an address to an organization, with a role. The answer says how they hear
 * of it: `emailed`, or `link` when the inviter passes the invitation's link on themselves.
 */
export const inviteToOrganizationMutationOptions = (qc: QueryClient) =>
  orgMut(
    qc,
    (v: {
      organizationId: string;
      email: string;
      role: AssignableRole;
    }): Promise<OrganizationInvitationResponse> =>
      createOrganizationInvitation(
        v.organizationId,
        { email: v.email, role: v.role },
        once(),
        { fallback: "Couldn't send the invitation. Try again." },
      ),
  );

/** Take back an invitation an organization sent, whatever state it is in. */
export const cancelSentInvitationMutationOptions = (qc: QueryClient) =>
  orgMut(qc, (v: { organizationId: string; invitationId: string }) =>
    cancelOrganizationInvitation(v.organizationId, v.invitationId, once(), {
      fallback: "Couldn't cancel the invitation. Try again.",
    }),
  );

/** End somebody's membership of an organization. The server refuses removing its owner, in words. */
export const removeOrganizationMemberMutationOptions = (qc: QueryClient) =>
  orgMut(qc, (v: { organizationId: string; personId: string }) =>
    removeOrganizationMember(v.organizationId, v.personId, once(), {
      fallback: "Couldn't remove them. Try again.",
    }),
  );

/**
 * Give a member of an organization another role. Which roles the person asking may give is the
 * server's verdict on each member (`assignableRoles`), and a change it refuses is refused in words.
 * Everything about organizations is read again, the list of the person's own included: the role
 * that changed can be theirs.
 */
export const changeMemberRoleMutationOptions = (qc: QueryClient) =>
  orgMut(
    qc,
    async (v: {
      organizationId: string;
      personId: string;
      /** Only a role this app knows: one from `givableRoles`. */
      role: KnownRole;
    }): Promise<OrganizationMemberSummary> =>
      (
        await updateOrganizationMember(
          v.organizationId,
          v.personId,
          { role: v.role },
          once(),
          { fallback: "Couldn't change their role. Try again." },
        )
      ).member,
  );

/**
 * Leave an organization, as the person signed in.
 *
 * Somebody who leaves the one they are working in is moved to another of theirs the way a switch
 * moves them: the session first, then `leave` (the caller takes them home), then the app changes
 * over. Nothing is read again before that, so no screen asks the organization just left for
 * anything. Should the session not move, the list of their organizations moves it when it is read
 * (./queries.ts).
 */
export function leaveOrganizationMutationOptions(
  queryClient: QueryClient,
  leave: () => Promise<void> = async () => {},
) {
  return mutationOptions({
    mutationFn: (organizationId: string): Promise<void> =>
      removeOrganizationMember(organizationId, "me", once(), {
        fallback: "Couldn't leave the organization. Try again.",
      }),
    onSuccess: async (_done, organizationId) => {
      const next = queryClient
        .getQueryData<OwnOrganizations | null>(organizationKeys.mine())
        ?.organizations.find((one) => one.id !== organizationId);
      if (next && currentOrganizationId() === organizationId) {
        const moved = await workIn(next.id).then(
          () => true,
          () => false,
        );
        if (moved) {
          await leave();
          setCurrentOrganization(next.id);
        }
      }
      await invalidateOrganizations(queryClient);
    },
  });
}
