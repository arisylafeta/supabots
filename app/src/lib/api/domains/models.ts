import type { ModelsRoutes } from "@server-routes/models.routes";
import * as H from "../hc-client";
import type * as M from "../models";

const C = H.hcFactory((b, i) => H.hc<ModelsRoutes>(b, i));

export const getAiConnection = C.g0((c) => c["ai-connection"].$get());
export const getModelCatalogue = C.q0((c, q) =>
  c["model-catalogue"].$get({
    query: q.view ? { view: q.view as "offered" | "all" } : {},
  }),
);
export const getModelChoice = C.g2((c, personId, conversationId) =>
  c.people[":personId"]["model-choices"][":conversationId"].$get({
    param: { personId, conversationId },
  }),
);
export const listLinkedAccountProviders = C.q0((c, query) =>
  c["linked-account-providers"].$get({ query }),
);
export const replaceAiConnection = C.asB0<M.AiConnectionInput, M.AiConnection>(
  (c, json, o) => c["ai-connection"].$put({ json }, o),
);
export const replaceModelChoice = C.b2(
  (
    c,
    personId,
    conversationId,
    json: { model: string | null; effort: string | null },
    o,
  ) =>
    c.people[":personId"]["model-choices"][":conversationId"].$put(
      { param: { personId, conversationId }, json },
      o,
    ),
);

export const deleteLinkedAccount = H.d2("/people", "/linked-accounts");
export const linkAccount = H.p1<
  { provider: "slack" | "github" },
  M.SlackLinkCode | M.GitHubAuthorization
>("/people", "/linked-accounts/link");
export const listLinkedAccounts = H.q1<
  H.Pg<"linkedAccounts", M.LinkedAccount>,
  H.Cp
>("/people", "/linked-accounts");
