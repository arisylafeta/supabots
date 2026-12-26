import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useLayoutEffect, useState } from "react";
import { ChannelAvatar } from "@/components/channels/avatar";
import {
  ConversationHeader,
  ConversationTitle,
} from "@/components/channels/conversation-header";
import {
  ConversationIntro,
  ConversationIntroPlaceholder,
} from "@/components/channels/conversation-intro";
import {
  createSeedChatMessage,
  PendingChatShell,
} from "@/components/chat/pending-chat-shell";
import { agentListQueryOptions, agentQueryOptions } from "@/lib/agents/queries";
import {
  readPendingStart,
  startedChannelFor,
} from "@/lib/channels/pending-start";
import type { BotChatMessage } from "@/lib/chat/types";

export const Route = createFileRoute("/_authed/_app/start/$startId")({
  component: RouteComponent,
});

/**
 * The conversation a message from Home is starting, before the channel exists.
 *
 * Rendered with the unified `PendingChatShell` (`MessageList` + `Composer`) so the Bot intro,
 * seed message, working strip, and composer share the exact same geometry as `ChannelChat`.
 */
function RouteComponent() {
  const { startId } = Route.useParams();
  const [pending] = useState(() => readPendingStart(startId));
  const [seed] = useState(() =>
    pending ? createSeedChatMessage(pending.text, `pending-${startId}`) : null,
  );

  const agentId = pending?.agentId ?? null;
  const roster = useQuery(agentListQueryOptions());
  const listed = agentId
    ? roster.data?.find((agent) => agent.id === agentId)
    : undefined;
  const fetched = useQuery({
    ...agentQueryOptions(agentId ?? ""),
    enabled: Boolean(agentId) && roster.data !== undefined && !listed,
  });
  const bot = listed ?? fetched.data;

  const [shown, setShown] = useState<readonly BotChatMessage[]>([]);
  useLayoutEffect(() => {
    if (seed) setShown([seed]);
  }, [seed]);

  const [started] = useState(() => startedChannelFor(startId));
  if (started)
    return (
      <Navigate
        params={{ channelId: started }}
        replace
        to="/channel/$channelId"
      />
    );
  if (!pending || !seed) return <Navigate replace to="/" />;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ConversationHeader>
        {agentId ? (
          <ChannelAvatar participantIds={[agentId]} size={32} />
        ) : null}
        <ConversationTitle
          className={agentId ? undefined : "font-normal text-muted-foreground"}
        >
          {agentId ? (bot?.name ?? "") : "Picking a Bot"}
        </ConversationTitle>
      </ConversationHeader>
      <PendingChatShell
        avatarDesign={bot?.avatarDesign}
        botId={bot?.id ?? agentId ?? undefined}
        botName={bot?.name ?? "Bot"}
        botSeed={bot?.avatarSeed ?? agentId ?? startId}
        busy
        disabled
        intro={
          bot ? (
            <ConversationIntro agent={bot} />
          ) : (
            <ConversationIntroPlaceholder />
          )
        }
        messages={shown}
        onSubmit={() => undefined}
      />
    </div>
  );
}
