import { queryOptions } from "@tanstack/react-query";
import { getModelCatalogue, getModelChoice } from "@/lib/api/domains/models";
import type {
  ModelCatalogue as ApiModelCatalogue,
  ModelChoice,
  ModelOption,
} from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";

/**
 * The models a person may pick for a built-in Bot's run. See server/src/model-catalogue.ts.
 */
export type { ModelOption };
export type ModelSource = ApiModelCatalogue["source"];
export type ModelExposure = ApiModelCatalogue["exposure"];
export type ModelCatalogue = Omit<ApiModelCatalogue, "provider" | "listed"> & {
  provider: string;
};
export type AvailableModels = Omit<
  ApiModelCatalogue,
  "provider" | "choosable"
> & { provider: string };
export type ConversationModel = ModelChoice;

export const modelKeys = {
  all: ["models"] as const,
  catalogue: ["models", "catalogue"] as const,
  available: ["models", "available"] as const,
  conversation: (channelId: string) =>
    ["models", "conversation", channelId] as const,
};

export function modelCatalogueQueryOptions() {
  return queryOptions({
    queryKey: modelKeys.catalogue,
    queryFn: async ({ signal }): Promise<ModelCatalogue> =>
      getModelCatalogue(
        organizationId(),
        { view: "offered" },
        { signal, fallback: "Couldn't load models" },
      ),
    // The server keeps the provider's listing for ten minutes; asking more often learns nothing.
    staleTime: 5 * 60_000,
  });
}

/** Admin only: the whole listing, for choosing the model allowlist. */
export function availableModelsQueryOptions() {
  return queryOptions({
    queryKey: modelKeys.available,
    queryFn: async ({ signal }): Promise<AvailableModels> =>
      getModelCatalogue(
        organizationId(),
        { view: "all" },
        { signal, fallback: "Couldn't load the models" },
      ),
    staleTime: 5 * 60_000,
  });
}

/**
 * The model and effort the signed-in person picked for one conversation, each null for the
 * default. Null too while an admin has picking off, or when the saved pick is no longer offered:
 * the server answers with what a run there would use.
 */
export function conversationModelQueryOptions(channelId: string) {
  return queryOptions({
    queryKey: modelKeys.conversation(channelId),
    queryFn: async ({ signal }): Promise<ConversationModel> =>
      getModelChoice(organizationId(), "me", channelId, {
        signal,
        fallback: "Couldn't load this conversation's model",
      }),
  });
}
