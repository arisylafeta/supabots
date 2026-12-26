import type {
  MediaSettingsResponse,
  ProviderKeyMutationResponse,
  UpdateMediaSettingsRequest,
  VaultKeyProviderId,
} from "@openbot/shared/provider-registry";
import {
  mutationOptions,
  type QueryClient,
  queryOptions,
} from "@tanstack/react-query";
import { aiConnectionKeys } from "@/lib/ai-connection/queries";
import { ClientError, client } from "@/lib/client";
import { credentialKeys } from "@/lib/credentials/queries";
import { modelKeys } from "@/lib/models/queries";

const CSRF_HEADERS = { "x-botos-chat": "1" } as const;

export const mediaSettingsKeys = {
  all: ["media-settings"] as const,
  current: ["media-settings", "current"] as const,
};

/**
 * Fetches workspace AI provider connection statuses (zero secrets) and default Voice/Image settings.
 * Returns `null` when an older server answers 404 so Settings degrades gracefully.
 */
export function mediaSettingsQueryOptions() {
  return queryOptions({
    queryKey: mediaSettingsKeys.current,
    queryFn: async ({ signal }): Promise<MediaSettingsResponse | null> => {
      try {
        const response = await client("/api/media/settings", {
          signal,
          fallback: "Couldn't load AI & Models settings.",
        });
        return (await response.json()) as MediaSettingsResponse;
      } catch (error) {
        if (error instanceof ClientError && error.status === 404) {
          return null;
        }
        throw error;
      }
    },
  });
}

function patchProviderStatusInCache(
  queryClient: QueryClient,
  updated: ProviderKeyMutationResponse["provider"],
) {
  const patch = <
    T extends {
      id: string;
      connected: boolean;
      source: string;
      hasVaultKey?: boolean;
      hasEnvKey?: boolean;
    },
  >(
    list: T[],
  ) =>
    list.map((item) =>
      item.id === updated.id
        ? {
            ...item,
            connected: updated.connected,
            source: updated.source,
            hasVaultKey: updated.hasVaultKey,
            hasEnvKey: updated.hasEnvKey,
          }
        : item,
    );
  queryClient.setQueryData<MediaSettingsResponse | null>(
    mediaSettingsKeys.current,
    (prev) =>
      prev
        ? {
            ...prev,
            providers: patch(prev.providers),
            ...(prev.piProviders
              ? { piProviders: patch(prev.piProviders) }
              : {}),
          }
        : prev,
  );
}

const KEY_INVALIDATION = [
  mediaSettingsKeys.all,
  credentialKeys.all,
  modelKeys.all,
  aiConnectionKeys.all,
] as const;

function invalidateProviderKeyQueries(queryClient: QueryClient) {
  for (const queryKey of KEY_INVALIDATION)
    void queryClient.invalidateQueries({ queryKey });
}

export const updateMediaSettingsMutationOptions = (qc: QueryClient) =>
  mutationOptions({
    mutationFn: async (
      input: UpdateMediaSettingsRequest,
    ): Promise<MediaSettingsResponse> =>
      (
        await client("/api/media/settings", {
          method: "PATCH",
          body: input,
          fallback: "Couldn't save AI & Models settings.",
        })
      ).json() as Promise<MediaSettingsResponse>,
    onSuccess: (updated, variables) => {
      qc.setQueryData(mediaSettingsKeys.current, updated);
      if (variables.providerKey) invalidateProviderKeyQueries(qc);
    },
  });

function providerKeyMutation<
  TInput extends { provider: VaultKeyProviderId | string },
>(qc: QueryClient, request: (input: TInput) => Promise<Response>) {
  return mutationOptions({
    mutationFn: async (input: TInput): Promise<ProviderKeyMutationResponse> =>
      (await request(input)).json() as Promise<ProviderKeyMutationResponse>,
    onSuccess: (data) => {
      patchProviderStatusInCache(qc, data.provider);
      invalidateProviderKeyQueries(qc);
    },
  });
}

/** Saves or rotates an API key write-only in the encrypted Vault for any core or Pi provider. */
export const saveProviderKeyMutationOptions = (qc: QueryClient) =>
  providerKeyMutation(
    qc,
    (input: { provider: VaultKeyProviderId | string; apiKey: string }) =>
      client(`/api/providers/keys/${encodeURIComponent(input.provider)}`, {
        method: "PUT",
        headers: CSRF_HEADERS,
        body: { apiKey: input.apiKey },
        fallback: "Couldn't save API key.",
      }),
  );

/** Revokes a saved Vault API key for any core or Pi provider (keeping env fallback if set). */
export const deleteProviderKeyMutationOptions = (qc: QueryClient) =>
  providerKeyMutation(qc, (input: { provider: VaultKeyProviderId | string }) =>
    client(`/api/providers/keys/${encodeURIComponent(input.provider)}`, {
      method: "DELETE",
      headers: CSRF_HEADERS,
      fallback: "Couldn't remove API key.",
    }),
  );
