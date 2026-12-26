import * as H from "../hc-client";
import type * as M from "../models";

export const advanceOnboarding = H.p1<
  H.Wr<"step", number>,
  H.Wr<"onboarding", M.OnboardingStatus>
>("/people", "/onboarding/advance");
export const completeOnboarding = H.x1<H.Wr<"onboarding", M.OnboardingStatus>>(
  "/people",
  "/onboarding/complete",
);
export const getPerson = H.g1<M.GetPersonResponse>("/people");
export const getPreferences = H.g1<M.Preferences>("/people", "/preferences");
export const getStandingInstructions = H.g1<H.Wr<"instructions", string>>(
  "/people",
  "/instructions",
);
export const listPeople = H.q0<
  H.Pg<"people", M.Person>,
  { search?: string; limit?: number; cursor?: string }
>("/people");
export const restorePersonAccess = H.x1<H.Wr<"person", M.Person>>(
  "/people",
  "/restore-access",
);
export const revokePersonAccess = H.x1<H.Wr<"person", M.Person>>(
  "/people",
  "/revoke-access",
);
export const updatePerson = H.k1<
  { name?: string; role?: M.AssignableRole },
  H.Wr<"person", M.Person>
>("/people");
export const updatePreferences = H.k1<
  M.UpdatePreferencesRequest,
  M.Preferences
>("/people", "/preferences");
export const updateStandingInstructions = H.k1<
  H.Wr<"instructions", string>,
  H.Wr<"instructions", string>
>("/people", "/instructions");
