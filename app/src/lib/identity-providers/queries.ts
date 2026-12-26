import { queryOptions } from "@tanstack/react-query";
import { listIdentityProviders } from "@/lib/api/domains/enterprise";
import { allPages } from "@/lib/api/every-page";
import type { IdentityProvider as ApiIdentityProvider } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { ClientError } from "@/lib/client";

/** An enterprise identity provider registered at runtime. */
export type IdentityProvider = Omit<ApiIdentityProvider, "id"> & {
  providerId: string;
};

/** Registered providers, or `{ managedHere: false }` when managed by the primary org. */
export type IdentityProviders =
  | { managedHere: true; providers: IdentityProvider[] }
  | { managedHere: false };

export const identityProviderKeys = {
  all: ["identity-providers"] as const,
  list: () => ["identity-providers", "list"] as const,
};

/** Loads all registered identity providers across pages (no secrets in projection). */
export function identityProviderListQueryOptions() {
  return queryOptions({
    queryKey: identityProviderKeys.list(),
    queryFn: async ({ signal }): Promise<IdentityProviders> => {
      try {
        const list = await allPages("identityProviders", (p) =>
          listIdentityProviders(organizationId(), p, {
            signal,
            fallback: "Could not load identity providers",
          }),
        );
        return {
          managedHere: true,
          providers: list.map(({ id, ...provider }) => ({
            providerId: id,
            ...provider,
          })),
        };
      } catch (error) {
        if (
          error instanceof ClientError &&
          error.status === 403 &&
          error.code === "PERMISSION_DENIED"
        )
          return { managedHere: false };
        throw error;
      }
    },
  });
}
