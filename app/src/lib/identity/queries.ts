import { queryOptions } from "@tanstack/react-query";
import {
  listLinkedAccountProviders,
  listLinkedAccounts,
} from "@/lib/api/domains/models";
import { allPages } from "@/lib/api/every-page";
import type { LinkedAccount } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { ClientError } from "@/lib/client";

export type { LinkedAccount };

export const identityKeys = {
  all: ["identity"] as const,
  links: () => [...identityKeys.all, "links"] as const,
  providers: () => [...identityKeys.all, "providers"] as const,
};

const LOAD_FALLBACK = "Could not load your linked accounts";
const PROVIDERS_FALLBACK = "Could not load the account types you can link";

/** The API's code for "this deployment keeps no linked accounts at all". */
export const LINKED_ACCOUNTS_UNAVAILABLE = "LINKED_ACCOUNTS_UNAVAILABLE";

/** True only for the API's 503 with `LINKED_ACCOUNTS_UNAVAILABLE`. */
export function linkedAccountsAbsent(error: unknown): boolean {
  return (
    error instanceof ClientError &&
    error.status === 503 &&
    error.code === LINKED_ACCOUNTS_UNAVAILABLE
  );
}

export function linkedAccountsQueryOptions() {
  return queryOptions({
    queryKey: identityKeys.links(),
    queryFn: async ({ signal }): Promise<LinkedAccount[]> => {
      try {
        return await allPages("linkedAccounts", (p) =>
          listLinkedAccounts(organizationId(), "me", p, {
            ...(signal ? { signal } : {}),
            fallback: LOAD_FALLBACK,
          }),
        );
      } catch (error) {
        if (linkedAccountsAbsent(error)) return [];
        throw error;
      }
    },
  });
}

/** Which account types this deployment can link a person to. */
export type IdentityProviders = { slack: boolean; github: boolean };

export function identityProvidersQueryOptions() {
  return queryOptions({
    queryKey: identityKeys.providers(),
    queryFn: async ({ signal }): Promise<IdentityProviders> => {
      try {
        const page = await listLinkedAccountProviders(
          organizationId(),
          { limit: 100 },
          { signal, fallback: PROVIDERS_FALLBACK },
        );
        const offered = page.linkedAccountProviders.map(
          (provider) => provider.id,
        );
        return {
          slack: offered.includes("slack"),
          github: offered.includes("github"),
        };
      } catch (error) {
        // No linked accounts here, so nothing is linkable.
        if (linkedAccountsAbsent(error)) return { slack: false, github: false };
        throw error;
      }
    },
  });
}
