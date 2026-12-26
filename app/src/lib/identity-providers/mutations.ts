import type { QueryClient } from "@tanstack/react-query";
import {
  createIdentityProvider,
  deleteIdentityProvider,
} from "@/lib/api/domains/enterprise";
import { invMut, once } from "@/lib/api/every-page";
import type {
  OidcIdentityProviderRequest,
  SamlIdentityProviderRequest,
} from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { identityProviderKeys } from "./queries";

const FALLBACK = "Could not change that identity provider";

/** SAML or OIDC provider registration payload. */
export type IdentityProviderInput =
  | (Omit<SamlIdentityProviderRequest, "id"> & { providerId: string })
  | (Omit<OidcIdentityProviderRequest, "id"> & { providerId: string });

export const registerIdentityProviderMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [identityProviderKeys.all],
    async ({ providerId, ...rest }: IdentityProviderInput): Promise<void> => {
      await createIdentityProvider(
        organizationId(),
        { id: providerId, ...rest },
        once(),
        { fallback: FALLBACK },
      );
    },
  );

export const deleteIdentityProviderMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [identityProviderKeys.all],
    async (providerId: string): Promise<void> => {
      await deleteIdentityProvider(organizationId(), providerId, once(), {
        fallback: FALLBACK,
      });
    },
  );
