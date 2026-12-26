import type { QueryClient } from "@tanstack/react-query";
import {
  restorePersonAccess,
  revokePersonAccess,
  updatePerson,
} from "@/lib/api/domains/people";
import { invMut, once } from "@/lib/api/every-page";
import { organizationId } from "@/lib/api/request";
import { type Person, peopleKeys, personOf } from "./queries";

const FALLBACK = "Could not update that person";

export const setPersonRoleMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [peopleKeys.all],
    async (v: { userId: string; role: "admin" | "member" }): Promise<Person> =>
      personOf(
        (
          await updatePerson(
            organizationId(),
            v.userId,
            { role: v.role },
            once(),
            { fallback: FALLBACK },
          )
        ).person,
      ),
  );

/** Remove somebody's access, or give it back. */
export const setPersonAccessMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [peopleKeys.all],
    async (v: { userId: string; revoked: boolean }): Promise<Person> =>
      personOf(
        (
          await (v.revoked ? revokePersonAccess : restorePersonAccess)(
            organizationId(),
            v.userId,
            once(),
            { fallback: FALLBACK },
          )
        ).person,
      ),
  );
