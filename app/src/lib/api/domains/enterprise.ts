import type { ReviewerGuidanceRoutes } from "@server-routes/reviewer-guidance.routes";
import type { TeamsRoutes } from "@server-routes/teams.routes";
import * as H from "../hc-client";
import type * as M from "../models";

const T = H.hcFactory((b, i) => H.hc<TeamsRoutes>(b, i));
const G = H.hcFactory((b, i) => H.hc<ReviewerGuidanceRoutes>(b, i));
const TB = "/team-bots";
const IDP = "/identity-providers";
const AE = "/audit-events";
const WI = "/what-if";
type WhatIfCheck = {
  action: M.WhatIfAction;
  labels: M.WhatIfLabels;
  result: M.WhatIfResult;
};

export const listTeams = T.q0((c, query) => c.teams.$get({ query }));
export const getReviewerGuidance = G.g0((c) => c["reviewer-guidance"].$get());
export const deleteReviewerGuidance = G.a0((c, o) =>
  c["reviewer-guidance"].$delete({}, o),
);
export const getReviewerGuidanceReplaySample =
  G.asQ0<M.ReviewerGuidanceReplaySample>((c, query) =>
    c["reviewer-guidance"].replay.$get({ query }),
  );
export const checkReviewerGuidance = G.asB0<
  H.Wr<"text", string>,
  {
    summary: string | null;
    explanation: string;
    check: M.ReviewerGuidanceCheck;
  }
>((c, json, o) => c["reviewer-guidance"].check.$post({ json }, o));
export const replaceReviewerGuidance = G.asB0<
  H.Wr<"text", string>,
  {
    guidance: string;
    summary: string | null;
    explanation: string;
    check: M.ReviewerGuidanceCheck;
  }
>((c, json, o) => c["reviewer-guidance"].$put({ json }, o));
export const replayReviewerGuidance = G.asB0<
  { text: string; limit?: number },
  M.ReviewerGuidanceReplay
>((c, json, o) => c["reviewer-guidance"].replay.$post({ json }, o));

export const answerTeamBotConsent = H.p1<{
  serverId: string;
  decision: M.TeamBotConsentAnswerDecision;
}>(TB, "/answer-consent");
export const askAuditEvents = H.p0<
  { question: string; timeZone?: string },
  M.AuditAnswer
>(`${AE}/ask`);
export const askWhatIf = H.p0<H.Wr<"question", string>, M.WhatIfReading>(
  `${WI}/ask`,
);
export const assignTeamBot = H.h2<M.PublishedTeamBot>(
  "PUT",
  TB,
  "/group-assignments",
);
export const checkWhatIf = H.p0<
  { action: M.WhatIfAction; question?: string },
  WhatIfCheck
>(`${WI}/check`);
export const clearTeamBotConsents = H.x1("/people", "/clear-team-bot-consents");
export const createIdentityProvider = H.p0<
  M.SamlIdentityProviderRequest | M.OidcIdentityProviderRequest,
  H.Wr<"identityProvider", M.IdentityProvider>
>(IDP);
export const deleteIdentityProvider = H.d1(IDP);
export const explainAuditEvent = H.g1<
  WhatIfCheck & { recorded: M.WhatIfRecorded }
>(`${WI}/explanations`);
export const exportAuditEvents = H.q0<string, M.ExportAuditEventsParams>(
  `${AE}/export`,
);
export const getAuditEventVocabulary = H.g0<M.AuditVocabulary>(
  `${AE}/vocabulary`,
);
export const listAuditEvents = H.q0<
  H.Pg<"auditEvents", M.AuditEvent>,
  M.ListAuditEventsParams
>(AE);
export const listIdentityProviders =
  H.q0<H.Pg<"identityProviders", M.IdentityProvider>>(IDP);
export const listTeamBots = H.q0<H.Pg<"teamBots", M.TeamBot>>(TB);
export const publishTeamBot = H.u1<
  {
    audience: M.TeamBotAudience;
    emails?: string[];
    groups?: string[];
    teams?: string[];
  },
  M.PublishedTeamBot
>(TB);
export const unassignTeamBot = H.d2(TB, "/group-assignments");
export const unpublishTeamBot = H.d1(TB);
