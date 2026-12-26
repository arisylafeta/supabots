import type { QueryClient } from "@tanstack/react-query";
import {
  approveAppAccessRequest,
  approveBotApp,
  createAppAccessRequest,
  deleteAppAccessRequest,
  dismissAppAccessRequest,
  giveBotApp as giveBotAppOperation,
  takeBackBotApp,
} from "@/lib/api/domains/bot-grants";
import { invMut, once } from "@/lib/api/every-page";
import type { AppAccessApproval } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { pluginKeys } from "@/lib/plugins/queries";
import { accessRequestOf } from "./queries";

const FALLBACK = "That request could not be sent.";

/*
 * EVERY PLUGIN SCREEN, AND ON `onSettled`, for the reason `invalidatePlugins` in
 * `lib/plugins/mutations.ts` sets out: approving does several durable things in a row — switch the
 * app on, grant its tools, record a Shared approval — and a refusal partway leaves the earlier ones
 * standing. The app-access keys sit under `pluginKeys.all`, so one invalidation covers the Bot page,
 * the card, the inbox and the plugin screens the approval just changed.
 */
const mut = <V, R>(qc: QueryClient, fn: (v: V) => Promise<R>) =>
  invMut(qc, [pluginKeys.all], fn, "settled");

/** What approving does, as the inbox and the card read it. */
const approvalOf = (a: AppAccessApproval) => ({
  request: accessRequestOf(a.appAccessRequest),
  enabled: a.enabled,
  granted: a.granted,
});

/**
 * Ask an administrator for access to one app on one Bot. The server decides what is asked for from
 * the app's state; a second press answers with the request already pending.
 */
export const requestAppAccessMutationOptions = (qc: QueryClient) =>
  mut(qc, async (v: { agentId: string; app: string }) => ({
    request: accessRequestOf(
      await createAppAccessRequest(
        organizationId(),
        { botId: v.agentId, appId: v.app },
        once(),
        { fallback: FALLBACK },
      ),
    ),
  }));

/** Withdraw one's own pending request. */
export const cancelAppAccessRequestMutationOptions = (qc: QueryClient) =>
  mut(qc, (id: string) =>
    deleteAppAccessRequest(organizationId(), id, once(), {
      fallback: "That request could not be withdrawn.",
    }),
  );

/**
 * Approve a request by doing what it asks. `refs` names the tools to grant; absent, the Bot is
 * granted the app's read-only tools only, and an app with none is answered 409 with a sentence
 * pointing at the Bot's page, where the others are chosen. Answers with what changed.
 */
export const approveAppAccessRequestMutationOptions = (qc: QueryClient) =>
  mut(qc, async (v: { id: string; refs?: string[] }) =>
    approvalOf(
      await approveAppAccessRequest(
        organizationId(),
        v.id,
        once(),
        // No actions named sends no body: the Bot then gets the actions that only read.
        v.refs ? { actions: v.refs } : undefined,
        { fallback: "That request could not be approved." },
      ),
    ),
  );

/**
 * An administrator's one press: file the request this app needs on this Bot and approve it in the
 * same step, through the inbox's own approval — the app switched on and its read-only actions
 * granted, with the trail two presses would leave. Answers with what changed, or the sentence for
 * what is missing (an OAuth client, a broker key) when it cannot be done from here.
 */
export const approveBotAppMutationOptions = (qc: QueryClient) =>
  mut(qc, async (v: { agentId: string; app: string }) =>
    approvalOf(
      await approveBotApp(organizationId(), v.agentId, v.app, once(), {
        fallback: "Couldn't turn that app on. Try again.",
      }),
    ),
  );

/**
 * Give one of your own apps to a Bot you own: its read-only actions, run on whoever is asking's own
 * account. A plain function as well as a mutation, because the New Bot sheet gives several in a row
 * right after the Bot is made, outside any one press.
 */
export async function giveBotApp(v: {
  agentId: string;
  app: string;
}): Promise<{ granted: string[] }> {
  const given = await giveBotAppOperation(
    organizationId(),
    v.agentId,
    v.app,
    once(),
    { fallback: "Couldn't give that app to this Bot." },
  );
  return { granted: given.given };
}

/** One press of "Let it use your Gmail", on the card or a Bot's page. */
export const giveBotAppMutationOptions = (qc: QueryClient) =>
  mut(qc, giveBotApp);

/** Take back what you gave a Bot you own. Anything an admin gave it stays. */
export const takeBackBotAppMutationOptions = (qc: QueryClient) =>
  mut(qc, async (v: { agentId: string; app: string }) => ({
    revoked: (
      await takeBackBotApp(organizationId(), v.agentId, v.app, once(), {
        fallback: "Couldn't take that app back.",
      })
    ).takenBack,
  }));

/** Dismiss a request without changing anything else. */
export const dismissAppAccessRequestMutationOptions = (qc: QueryClient) =>
  mut(qc, async (id: string) =>
    accessRequestOf(
      await dismissAppAccessRequest(organizationId(), id, once(), {
        fallback: "That request could not be dismissed.",
      }),
    ),
  );
