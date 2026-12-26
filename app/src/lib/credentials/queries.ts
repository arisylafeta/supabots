import { queryOptions } from "@tanstack/react-query";
import { getModelKey, listCredentials } from "@/lib/api/domains/passwords";
import { allPages } from "@/lib/api/every-page";
import type { Credential } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { ClientError } from "@/lib/client";

/** A credential the vault keeps, as the API shows it (never its secret). */
export type CredentialStatus = Credential;
export type ModelProvider = "openai" | "anthropic";
export type ModelKeyName = { provider: ModelProvider; keyId: string };

export const credentialKeys = {
  all: ["credentials"] as const,
  list: () => [...credentialKeys.all, "list"] as const,
  modelKey: () => [...credentialKeys.all, "model-key"] as const,
};

const FALLBACK = "Could not load credentials";

/** Every credential the vault keeps, live and revoked, oldest first: every page of the list. */
export const credentialListQueryOptions = () =>
  queryOptions({
    queryKey: credentialKeys.list(),
    queryFn: ({ signal }): Promise<CredentialStatus[]> =>
      allPages("credentials", (p) =>
        listCredentials(organizationId(), p, { signal, fallback: FALLBACK }),
      ),
  });

/**
 * Which model key the Bots read, or null where this OpenBot's Bots read none from the vault (the
 * API's not found).
 */
export function modelKeyQueryOptions() {
  return queryOptions({
    queryKey: credentialKeys.modelKey(),
    queryFn: async ({ signal }): Promise<ModelKeyName | null> => {
      try {
        const { provider, keyId } = await getModelKey(organizationId(), {
          signal,
          fallback: FALLBACK,
        });
        return { provider, keyId };
      } catch (error) {
        if (
          error instanceof ClientError &&
          error.code === "MODEL_KEY_NOT_FOUND"
        )
          return null;
        throw error;
      }
    },
  });
}
