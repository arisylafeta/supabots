import type { CredentialsRoutes } from "@server-routes/credentials.routes";
import * as H from "../hc-client";
import type * as M from "../models";

const C = H.hcFactory((b, i) => H.hc<CredentialsRoutes>(b, i));

export const listCredentials = C.q0((c, query) =>
  c.credentials.$get({ query }),
);
export const createCredential = C.b0((c, json: M.CredentialInput, o) =>
  c.credentials.$post({ json }, o),
);
export const revokeCredential = C.a1((c, credentialId, o) =>
  c.credentials[":credentialId"].revoke.$post({ param: { credentialId } }, o),
);
export const getModelKey = C.g0((c) => c["model-key"].$get());

export const cancelSignIn = H.x2<H.Wr<"signInRequest", M.SignInRequest>>(
  "/people",
  "/sign-in-requests",
  "/cancel",
);
export const deleteSavedLogin = H.d2("/people", "/saved-logins");
export const finishSignIn = H.x2<H.Wr<"signInRequest", M.SignInRequest>>(
  "/people",
  "/sign-in-requests",
  "/finish",
);
export const getSignInRequest = H.g2<H.Wr<"signInRequest", M.SignInRequest>>(
  "/people",
  "/sign-in-requests",
);
export const listSavedLogins = H.q1<{
  savedLogins: M.SavedLogin[];
  passwordManager: boolean;
  nextCursor: string | null;
}>("/people", "/saved-logins");
export const submitSignIn = H.p2<
  { username?: string; password: string; save?: boolean },
  H.Wr<"signInRequest", M.SignInRequest>
>("/people", "/sign-in-requests", "/submit");
export const submitSignInCode = H.p2<
  H.Wr<"code", string>,
  H.Wr<"signInRequest", M.SignInRequest>
>("/people", "/sign-in-requests", "/code");
export const takeOverSignIn = H.x2<H.Wr<"signInRequest", M.SignInRequest>>(
  "/people",
  "/sign-in-requests",
  "/take-over",
);
export const useSavedLogin = H.p2<
  H.Wr<"savedLoginId", string>,
  H.Wr<"signInRequest", M.SignInRequest>
>("/people", "/sign-in-requests", "/use-saved");
