import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import { replaceModelChoice } from "@/lib/api/domains/models";
import { once } from "@/lib/api/every-page";
import { organizationId } from "@/lib/api/request";
import { type ConversationModel, modelKeys } from "./queries";

/** Save the model and thinking effort one conversation runs on, or clear with null. */
export const saveConversationModel = (
  channelId: string,
  pick: ConversationModel,
): Promise<ConversationModel> =>
  replaceModelChoice(
    organizationId(),
    "me",
    channelId,
    { model: pick.model, effort: pick.effort },
    once(),
    { fallback: "Couldn't save the model. Try again." },
  );

export const setConversationModelMutationOptions = (qc: QueryClient) =>
  mutationOptions({
    mutationFn: (v: { channelId: string; pick: ConversationModel }) =>
      saveConversationModel(v.channelId, v.pick),
    onSettled: (_data, _error, v) =>
      qc.invalidateQueries({ queryKey: modelKeys.conversation(v.channelId) }),
  });
