import type { PeoplePrefsRoutes } from "@server-routes/people-prefs.routes";
import * as H from "../hc-client";
import type * as M from "../models";

const P = H.hcFactory((b, i) => H.hc<PeoplePrefsRoutes>(b, i));

export const advanceOnboarding = P.asB1<
  H.Wr<"step", number>,
  H.Wr<"onboarding", M.OnboardingStatus>
>((c, personId, json, o) =>
  c.people[":personId"].onboarding.advance.$post(
    { param: { personId }, json },
    o,
  ),
);
export const completeOnboarding = P.asA1<
  H.Wr<"onboarding", M.OnboardingStatus>
>((c, personId, o) =>
  c.people[":personId"].onboarding.complete.$post({ param: { personId } }, o),
);
export const getStandingInstructions = P.g1((c, personId) =>
  c.people[":personId"].instructions.$get({ param: { personId } }),
);
export const updateStandingInstructions = P.b1(
  (c, personId, json: H.Wr<"instructions", string>, o) =>
    c.people[":personId"].instructions.$patch({ param: { personId }, json }, o),
);
export const getPreferences = P.as1<M.Preferences>((c, personId) =>
  c.people[":personId"].preferences.$get({ param: { personId } }),
);
export const updatePreferences = P.asB1<
  M.UpdatePreferencesRequest,
  M.Preferences
>((c, personId, json, o) =>
  c.people[":personId"].preferences.$patch({ param: { personId }, json }, o),
);

export const getPerson = H.g1<M.GetPersonResponse>("/people");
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
