import type { SkinId, UserPreferences } from "@openbot/shared/user-preferences";
import {
  mutationOptions,
  type QueryClient,
  queryOptions,
  useQuery,
} from "@tanstack/react-query";
import { getPreferences, updatePreferences } from "@/lib/api/domains/people";
import { once } from "@/lib/api/every-page";
import type { UpdatePreferencesRequest } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { currentUserQueryOptions } from "@/lib/auth/queries";
import { getSkinId, setSkin } from "@/skins/store";
import { settingsKeys } from "./queries";

export type { MessageListEmphasis } from "@openbot/shared/user-preferences";

function savePreferences(
  userId: string | undefined,
  preferences: Partial<UserPreferences>,
  fallback: string,
): Promise<UserPreferences> {
  if (!userId) throw new Error("Sign in to save your preferences.");
  return updatePreferences(
    organizationId(),
    "me",
    preferences as UpdatePreferencesRequest,
    once(),
    { fallback },
  );
}

export const userPreferencesQueryOptions = (userId: string | undefined) =>
  queryOptions({
    queryKey: [...settingsKeys.all, "preferences", userId] as const,
    enabled: Boolean(userId),
    queryFn: ({ signal }): Promise<UserPreferences> =>
      getPreferences(organizationId(), "me", {
        signal,
        fallback: "Could not load your preferences",
      }),
  });

export function useUserPreferences() {
  const { data: user } = useQuery(currentUserQueryOptions());
  return {
    userId: user?.id,
    ...useQuery(userPreferencesQueryOptions(user?.id)),
  };
}

export const useMessageListEmphasis = () =>
  useUserPreferences().data?.messageListEmphasis ?? "agent";

/** Dismiss a notice optimistically and roll back if the save fails. */
export function dismissNoticeMutationOptions(
  qc: QueryClient,
  userId: string | undefined,
) {
  const queryKey = userPreferencesQueryOptions(userId).queryKey;
  return mutationOptions({
    mutationFn: (notice: string): Promise<UserPreferences> =>
      savePreferences(
        userId,
        { dismissedNotices: [notice] },
        "Could not save your preferences",
      ),
    onMutate: (notice) => {
      const previous = qc.getQueryData(queryKey);
      if (previous) {
        qc.setQueryData(queryKey, {
          ...previous,
          dismissedNotices: [...(previous.dismissedNotices ?? []), notice],
          noticesDue: (previous.noticesDue ?? []).filter((d) => d !== notice),
        });
      }
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) qc.setQueryData(queryKey, ctx.previous);
    },
    onSuccess: (prefs) => qc.setQueryData(queryKey, prefs),
  });
}

export const saveUserPreferencesMutationOptions = (
  qc: QueryClient,
  userId: string | undefined,
) =>
  mutationOptions({
    mutationFn: (prefs: Partial<UserPreferences>): Promise<UserPreferences> =>
      savePreferences(userId, prefs, "Could not save your preferences"),
    onSuccess: (prefs) =>
      qc.setQueryData(userPreferencesQueryOptions(userId).queryKey, prefs),
  });

export const saveSkinMutationKey = [
  ...settingsKeys.all,
  "preferences",
  "skin",
] as const;

/** Save UI skin optimistically across devices and roll back on failure. */
export function saveSkinMutationOptions(
  qc: QueryClient,
  userId: string | undefined,
) {
  const queryKey = userPreferencesQueryOptions(userId).queryKey;
  return mutationOptions({
    mutationKey: saveSkinMutationKey,
    mutationFn: (skin: SkinId): Promise<UserPreferences> =>
      savePreferences(userId, { skin }, "Could not save your skin"),
    onMutate: async (skin) => {
      const previousSkin = getSkinId();
      setSkin(skin);
      await qc.cancelQueries({ queryKey });
      const previous = qc.getQueryData(queryKey);
      if (previous) qc.setQueryData(queryKey, { ...previous, skin });
      return { previous, previousSkin };
    },
    onError: (_e, _s, ctx) => {
      if (!ctx) return;
      if (ctx.previous) qc.setQueryData(queryKey, ctx.previous);
      setSkin(ctx.previousSkin);
    },
    onSuccess: (prefs) => qc.setQueryData(queryKey, prefs),
  });
}
