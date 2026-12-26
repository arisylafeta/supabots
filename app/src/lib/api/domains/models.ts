import * as H from "../hc-client";
import type * as M from "../models";

export const deleteLinkedAccount = H.d2("/people", "/linked-accounts");
export const getAiConnection = H.g0<M.AiConnection>("/ai-connection");
export const getModelCatalogue = H.q0<
  M.ModelCatalogue,
  { view?: "offered" | "all" }
>("/model-catalogue");
export const getModelChoice = H.g2<M.ModelChoice>("/people", "/model-choices");
export const linkAccount = H.p1<
  { provider: "slack" | "github" },
  M.SlackLinkCode | M.GitHubAuthorization
>("/people", "/linked-accounts/link");
export const listLinkedAccountProviders = H.q0<
  H.Pg<"linkedAccountProviders", M.LinkedAccountProvider>,
  H.Cp
>("/linked-account-providers");
export const listLinkedAccounts = H.q1<
  H.Pg<"linkedAccounts", M.LinkedAccount>,
  H.Cp
>("/people", "/linked-accounts");
export const replaceAiConnection = H.u0<M.AiConnectionInput, M.AiConnection>(
  "/ai-connection",
);
export const replaceModelChoice = H.u2<
  { model: string | null; effort: string | null },
  M.ModelChoice
>("/people", "/model-choices");
