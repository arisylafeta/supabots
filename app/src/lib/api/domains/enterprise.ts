import * as H from "../hc-client";
import type * as M from "../models";

const TB = "/team-bots";
const RG = "/reviewer-guidance";
const IDP = "/identity-providers";
const AE = "/audit-events";
const WI = "/what-if";
type WhatIfCheck = {
  action: M.WhatIfAction;
  labels: M.WhatIfLabels;
  result: M.WhatIfResult;
};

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
export const checkReviewerGuidance = H.p0<
  H.Wr<"text", string>,
  {
    summary: string | null;
    explanation: string;
    check: M.ReviewerGuidanceCheck;
  }
>(`${RG}/check`);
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
export const deleteReviewerGuidance = H.h0("DELETE", RG);
export const explainAuditEvent = H.g1<
  WhatIfCheck & { recorded: M.WhatIfRecorded }
>(`${WI}/explanations`);
export const exportAuditEvents = H.q0<string, M.ExportAuditEventsParams>(
  `${AE}/export`,
);
export const getAuditEventVocabulary = H.g0<M.AuditVocabulary>(
  `${AE}/vocabulary`,
);
export const getReviewerGuidance = H.g0<{ guidance: string | null }>(RG);
export const getReviewerGuidanceReplaySample = H.q0<
  M.ReviewerGuidanceReplaySample,
  { limit?: number }
>(`${RG}/replay`);
export const listAuditEvents = H.q0<
  H.Pg<"auditEvents", M.AuditEvent>,
  M.ListAuditEventsParams
>(AE);
export const listIdentityProviders =
  H.q0<H.Pg<"identityProviders", M.IdentityProvider>>(IDP);
export const listTeamBots = H.q0<H.Pg<"teamBots", M.TeamBot>>(TB);
export const listTeams = H.q0<M.TeamPage>("/teams");
export const publishTeamBot = H.u1<
  {
    audience: M.TeamBotAudience;
    emails?: string[];
    groups?: string[];
    teams?: string[];
  },
  M.PublishedTeamBot
>(TB);
export const replaceReviewerGuidance = H.u0<
  H.Wr<"text", string>,
  {
    guidance: string;
    summary: string | null;
    explanation: string;
    check: M.ReviewerGuidanceCheck;
  }
>(RG);
export const replayReviewerGuidance = H.p0<
  { text: string; limit?: number },
  M.ReviewerGuidanceReplay
>(`${RG}/replay`);
export const unassignTeamBot = H.d2(TB, "/group-assignments");
export const unpublishTeamBot = H.d1(TB);
