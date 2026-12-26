import { attachmentUrl as storedAttachmentUrl } from "@openbot/shared/attachments";
import { type QueryClient, queryOptions } from "@tanstack/react-query";
import {
  addConversationMember,
  createConversation,
  listConversationMembers,
  listConversationMessages,
  removeConversationMember,
  sendConversationMessage,
} from "@/lib/api/domains/conversations";
import { allPages, invMut, once } from "@/lib/api/every-page";
import type { ConversationMessage } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import {
  type AgentChannel,
  channelKeys,
  channelOf,
} from "@/lib/channels/queries";
import type { SentFile } from "@/lib/computers/sent-file";

const TRANSCRIPT_LINES = 200;

export type GroupMessage = Omit<
  ConversationMessage,
  | "role"
  | "personId"
  | "botId"
  | "createdAt"
  | "declined"
  | "toolCalls"
  | "files"
> & {
  channelId: string;
  ownerUserId: string;
  agentId: string | null;
  createdAt: string;
  declined?: true;
  files?: SentFile[];
};
export type GroupPerson = {
  userId: string;
  email: string;
  name: string | null;
  creator: boolean;
};
export type GroupBot = { id: string; name: string };
export type GroupConversation = {
  bots: GroupBot[];
  people: GroupPerson[];
  messages: GroupMessage[];
};
export type GroupAttachmentInput = {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes?: number;
};
export type CreateGroupRequest = {
  botIds: string[];
  group: true;
  title?: string;
};

export const groupKeys = {
  detail: (channelId: string) => ["groups", channelId] as const,
};

function groupMessageOf(
  channelId: string,
  m: ConversationMessage,
): GroupMessage {
  return {
    id: m.id,
    channelId,
    ownerUserId: m.personId ?? "",
    agentId: m.botId,
    text: m.text,
    status: m.status,
    createdAt: m.createdAt ?? "",
    ...(m.reason !== undefined ? { reason: m.reason } : {}),
    ...(m.declined ? { declined: true } : {}),
    ...(m.answeredBy !== undefined ? { answeredBy: m.answeredBy } : {}),
    ...(m.consent !== undefined ? { consent: m.consent } : {}),
    ...(m.files?.length
      ? {
          files: m.files.map((f) => ({
            attachmentId: f.id,
            name: f.name,
            mimeType: f.mimeType,
            sizeBytes: f.sizeBytes,
            url: storedAttachmentUrl(f.id),
          })),
        }
      : {}),
  };
}

function awaitingFirstReply(data: GroupConversation | undefined) {
  const last = data?.messages.at(-1);
  return (
    last !== undefined &&
    last.agentId === null &&
    Date.now() - Date.parse(last.createdAt) < 10 * 60_000
  );
}

export function groupQueryOptions(channelId: string) {
  return queryOptions({
    queryKey: groupKeys.detail(channelId),
    queryFn: async (): Promise<GroupConversation> => {
      const fallback = "This group conversation could not be loaded.";
      const [members, newestFirst] = await Promise.all([
        allPages("members", (p) =>
          listConversationMembers(organizationId(), channelId, p, { fallback }),
        ),
        listConversationMessages(
          organizationId(),
          channelId,
          { limit: TRANSCRIPT_LINES },
          { fallback },
        ),
      ]);
      return {
        bots: members
          .filter((m) => m.kind === "bot")
          .map((m) => ({ id: m.id, name: m.name ?? "" })),
        people: members
          .filter((m) => m.kind === "person")
          .map((m) => ({
            userId: m.id,
            email: m.email ?? "",
            name: m.name,
            creator: m.creator ?? false,
          })),
        messages: newestFirst.messages
          .map((m) => groupMessageOf(channelId, m))
          .reverse(),
      };
    },
    refetchInterval: (query) =>
      query.state.data?.messages.some(
        (m) => m.status === "running" || m.status === "queued",
      ) || awaitingFirstReply(query.state.data)
        ? 1_500
        : false,
  });
}

export const sendGroupMessageMutationOptions = (
  queryClient: QueryClient,
  channelId: string,
) =>
  invMut(
    queryClient,
    [groupKeys.detail(channelId)],
    async (input: {
      id: string;
      text: string;
      agentId: string | null;
      attachments?: GroupAttachmentInput[];
    }) => {
      const payload = {
        id: input.id,
        text: input.text,
        botId: input.agentId,
        ...(input.attachments?.length
          ? { attachments: input.attachments }
          : {}),
      };
      await sendConversationMessage(
        organizationId(),
        channelId,
        payload as Parameters<typeof sendConversationMessage>[2],
        once(),
        { fallback: "Your message could not be sent to the group." },
      );
    },
    "settled",
  );

export const createGroupMutationOptions = (queryClient: QueryClient) =>
  invMut(
    queryClient,
    [channelKeys.all],
    async (
      input: string[] | { agentIds: string[]; title?: string },
    ): Promise<AgentChannel> => {
      const { agentIds, title } = Array.isArray(input)
        ? { agentIds: input, title: undefined }
        : input;
      const body: CreateGroupRequest = {
        botIds: agentIds,
        group: true,
        ...(title?.trim() ? { title: title.trim() } : {}),
      };
      const made = await createConversation(
        organizationId(),
        body as Parameters<typeof createConversation>[1],
        once(),
        { fallback: "The group could not be started." },
      );
      return channelOf(made.conversation);
    },
  );

export const addGroupMemberMutationOptions = (
  queryClient: QueryClient,
  channelId: string,
) =>
  invMut(
    queryClient,
    [groupKeys.detail(channelId)],
    async (email: string) => {
      await addConversationMember(
        organizationId(),
        channelId,
        { email },
        once(),
        { fallback: "That person could not be added." },
      );
    },
    "settled",
  );

export const removeGroupMemberMutationOptions = (
  queryClient: QueryClient,
  channelId: string,
) =>
  invMut(
    queryClient,
    [groupKeys.detail(channelId), channelKeys.all],
    async (userId: string) => {
      await removeConversationMember(
        organizationId(),
        channelId,
        userId,
        once(),
        { fallback: "That person could not be removed." },
      );
    },
    "settled",
  );
