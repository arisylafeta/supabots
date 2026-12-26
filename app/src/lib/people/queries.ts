import { infiniteQueryOptions } from "@tanstack/react-query";
import { listPeople } from "@/lib/api/domains/people";
import type { Person as ApiPerson } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { knownRole } from "@/lib/auth/roles";

/** Somebody who has signed in to this deployment. */
export type Person = Omit<ApiPerson, "role" | "needsName" | "onboarding"> & {
  role: "owner" | "admin" | "member";
};

/**
 * A person as the API answers them, in the shape this screen reads. A role a newer server names that
 * this app doesn't know is read as the least it could be, a member.
 */
export function personOf(
  person: Omit<Person, "role"> & { role: string },
): Person {
  return { ...person, role: knownRole(person.role) };
}

export const peopleKeys = {
  all: ["people"] as const,
  list: (search = "") => ["people", "list", { search }] as const,
};

/** One page of people, and where the next one starts. */
export type PeoplePage = {
  people: Person[];
  nextCursor: string | null;
};

/**
 * The people in this deployment, a page at a time.
 *
 * Paged because this list grows with the company. It used to fetch everybody on every render of the
 * screen, joined to their roles, accounts and sessions.
 *
 * The search goes to the server rather than filtering what arrived, for the same reason: the point
 * is to find somebody who is not on the first page.
 */
export function peopleListQueryOptions(search = "") {
  return infiniteQueryOptions({
    queryKey: peopleKeys.list(search),
    initialPageParam: "",
    queryFn: async ({ pageParam, signal }): Promise<PeoplePage> => {
      const page = await listPeople(
        organizationId(),
        {
          ...(search ? { search } : {}),
          ...(pageParam ? { cursor: pageParam as string } : {}),
        },
        { signal, fallback: "Could not load people" },
      );
      return {
        people: page.people.map(personOf),
        nextCursor: page.nextCursor,
      };
    },
    getNextPageParam: (page: PeoplePage) => page.nextCursor ?? undefined,
  });
}
