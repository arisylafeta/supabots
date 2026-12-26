import * as H from "../hc-client";
import type * as M from "../models";
import type { ApiRequestOptions } from "../request";

const C = "/conversations";
type ConvW = H.Wr<"conversation", M.Conversation>;

export const addConversationMember = H.p1<
  H.Wr<"email", string>,
  H.Wr<"personId", string>
>(C, "/members");
export const createConversation = H.p0<
  { botIds: string[]; group?: boolean; title?: string | null },
  ConvW
>(C);
export const createTranscription = (
  org: string,
  u: { file: Blob | File },
  headers: H.RequestHeaders,
  options?: ApiRequestOptions,
) =>
  H.hcForm<M.Transcription>(
    "POST",
    H.orgUrl(org, "/transcriptions"),
    { file: u.file },
    headers,
    options,
  );
export const deleteAttachment = H.d1("/attachments");
export const deleteConversation = H.hq1<void, { discardFailedStart?: boolean }>(
  "DELETE",
  C,
);
export const getConversation = H.g1<ConvW>(C);
export const getGetAttachmentUrl = (org: string, id: string) =>
  H.orgUrl(org, `/attachments/${H.enc(id)}`);
export const listConversationMembers = H.q1<
  H.Pg<"members", M.ConversationMember>
>(C, "/members");
export const listConversationMessages = H.q1<
  H.Pg<"messages", M.ConversationMessage>,
  H.Cp & { botId?: string }
>(C, "/messages");
export const listConversations = H.q0<
  H.Pg<"conversations", M.ConversationSummary>,
  H.Cp & { q?: string }
>(C);
export const listReactions = H.qr0<
  H.Pg<"reactions", M.Reaction>,
  H.Cp & { threadId: string }
>("/reactions");
export const markConversationRead = H.x1(C, "/mark-read");
export const recordConversationActivity = H.p1<{
  text: string;
  botId: string | null;
  at: string;
}>(C, "/activity");
export const removeConversationMember = H.d2(C, "/members");
export const routeConversationMessage = H.p0<
  { text: string; botId?: string; skillSlugs?: string[] },
  {
    botId: string;
    name: string;
    reason: string;
    fallback: boolean;
    viaMention: boolean;
    undecided?: string | null;
  }
>(`${C}/route`);
export const sendConversationMessage = H.p1<
  { id: string; text: string; botId?: string | null },
  { id?: string; queued: boolean }
>(C, "/messages");
export const signalConversationBusy = H.p1<H.Wr<"busy", boolean>>(
  C,
  "/signal-busy",
);
export const updateConversation = H.k1<
  { title?: string | null; pinned?: boolean },
  { summary?: string | null; pinned?: boolean }
>(C);
export const uploadConversationAttachment = (
  org: string,
  conversationId: string,
  u: { file: Blob | File; uploadGroup?: string },
  headers: H.RequestHeaders,
  options?: ApiRequestOptions,
) =>
  H.hcForm<M.Attachment>(
    "POST",
    H.orgUrl(org, `${C}/${H.enc(conversationId)}/attachments`),
    { file: u.file, uploadGroup: u.uploadGroup },
    headers,
    options,
  );
