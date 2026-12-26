import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import {
  advanceOnboarding,
  completeOnboarding,
} from "@/lib/api/domains/people";
import { once } from "@/lib/api/every-page";
import { organizationId } from "@/lib/api/request";
import { authKeys, type OnboardingStatus } from "@/lib/auth/queries";
import { channelKeys } from "@/lib/channels/queries";

const FALLBACK = "Onboarding could not be saved";

const invalidateCurrentUser = (qc: QueryClient) =>
  qc.invalidateQueries({
    queryKey: authKeys.currentUser(),
    refetchType: "all",
  });

export const advanceOnboardingMutationOptions = (qc: QueryClient) =>
  mutationOptions({
    mutationFn: async (step: number): Promise<OnboardingStatus> =>
      (
        await advanceOnboarding(organizationId(), "me", { step }, once(), {
          fallback: FALLBACK,
        })
      ).onboarding,
    onSuccess: () => invalidateCurrentUser(qc),
  });

export const completeOnboardingMutationOptions = (qc: QueryClient) =>
  mutationOptions({
    mutationFn: async (): Promise<OnboardingStatus> =>
      (
        await completeOnboarding(organizationId(), "me", once(), {
          fallback: FALLBACK,
        })
      ).onboarding,
    onSuccess: () =>
      Promise.all([
        invalidateCurrentUser(qc),
        qc.invalidateQueries({
          queryKey: channelKeys.list(),
          refetchType: "all",
        }),
      ]),
  });
