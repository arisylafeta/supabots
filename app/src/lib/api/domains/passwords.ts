import * as H from "../hc-client";
import type * as M from "../models";

export const cancelSignIn = H.x2<H.Wr<"signInRequest", M.SignInRequest>>(
  "/people",
  "/sign-in-requests",
  "/cancel",
);
export const createCredential = H.p0<M.CredentialInput, M.Credential>(
  "/credentials",
);
export const deleteSavedLogin = H.d2("/people", "/saved-logins");
export const finishSignIn = H.x2<H.Wr<"signInRequest", M.SignInRequest>>(
  "/people",
  "/sign-in-requests",
  "/finish",
);
export const getModelKey = H.g0<{
  provider: "openai" | "anthropic";
  keyId: string;
  set: boolean;
}>("/model-key");
export const getSignInRequest = H.g2<H.Wr<"signInRequest", M.SignInRequest>>(
  "/people",
  "/sign-in-requests",
);
export const listCredentials = H.q0<H.Pg<"credentials", M.Credential>, H.Cp>(
  "/credentials",
);
export const listSavedLogins = H.q1<{
  savedLogins: M.SavedLogin[];
  passwordManager: boolean;
  nextCursor: string | null;
}>("/people", "/saved-logins");
export const revokeCredential = H.x1<M.Credential>("/credentials", "/revoke");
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
