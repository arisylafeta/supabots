import { queryOptions } from "@tanstack/react-query";
import {
  getBotApp,
  listAppAccessRequests,
  listBotApps,
  listGiveableApps,
} from "@/lib/api/domains/bot-grants";
import { allPages } from "@/lib/api/every-page";
import type {
  AppAccessRequest as ApiAppAccessRequest,
  BotApp,
} from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
export type AppAccessRequestKind = NonNullable<BotApp["requestKind"]>;
export type AppAccess = Omit<BotApp, "id" | "title" | "pendingRequest"> & {
  key: string;
  displayName: string;
  request: BotApp["pendingRequest"];
};
export type AppAccessRequest = Omit<ApiAppAccessRequest, "appId" | "botId"> & {
  appKey: string;
  agentId: string | null;
};
export type AppAccessInbox = {
  requests: AppAccessRequest[];
  counts: { total: number; byApp: Record<string, number> };
};
export type GiveableApp = Pick<
  AppAccess,
  "key" | "displayName" | "logo" | "account"
>;

/** Under `["plugins"]` so plugin writes refresh app-access views automatically. */
export const appAccessKeys = {
  all: ["plugins", "app-access"] as const,
  bot: (agentId: string) => ["plugins", "app-access", "bot", agentId] as const,
  app: (agentId: string, app: string) =>
    ["plugins", "app-access", "bot", agentId, "app", app] as const,
  inbox: (app?: string) =>
    ["plugins", "app-access", "inbox", { app: app ?? null }] as const,
  giveable: ["plugins", "app-access", "giveable"] as const,
};

export function appAccessOf({
  id: key,
  title: displayName,
  pendingRequest: request,
  ...rest
}: BotApp): AppAccess {
  return { key, displayName, request, ...rest };
}

export function accessRequestOf({
  appId: appKey,
  botId: agentId,
  ...rest
}: ApiAppAccessRequest): AppAccessRequest {
  return { appKey, agentId, ...rest };
}

export function giveableAppsQueryOptions() {
  return queryOptions({
    queryKey: appAccessKeys.giveable,
    queryFn: async ({ signal }): Promise<GiveableApp[]> =>
      (
        await allPages("apps", (p) =>
          listGiveableApps(organizationId(), "me", p, {
            signal,
            fallback: "Couldn't load your apps.",
          }),
        )
      ).map(({ id: key, title: displayName, logo, account }) => ({
        key,
        displayName,
        logo,
        account,
      })),
  });
}

export function botAppsQueryOptions(agentId: string) {
  return queryOptions({
    queryKey: appAccessKeys.bot(agentId),
    queryFn: async ({ signal }): Promise<AppAccess[]> =>
      (
        await allPages("apps", (p) =>
          listBotApps(organizationId(), agentId, p, {
            signal,
            fallback: "This Bot's apps could not be loaded.",
          }),
        )
      ).map(appAccessOf),
  });
}

export function botAppQueryOptions(agentId: string, app: string) {
  return queryOptions({
    queryKey: appAccessKeys.app(agentId, app),
    queryFn: async ({ signal }): Promise<AppAccess> =>
      appAccessOf(
        await getBotApp(organizationId(), agentId, app, {
          signal,
          fallback: `What ${app} is for this Bot could not be loaded.`,
        }),
      ),
  });
}

export function appAccessInboxQueryOptions(enabled: boolean, app?: string) {
  return queryOptions({
    queryKey: appAccessKeys.inbox(app),
    queryFn: async ({ signal }): Promise<AppAccessInbox> => {
      const requests = await allPages("appAccessRequests", (p) =>
        listAppAccessRequests(
          organizationId(),
          { ...p, ...(app ? { appId: app } : {}) },
          { signal, fallback: "Access requests could not be loaded." },
        ),
      );
      const byApp: Record<string, number> = {};
      for (const request of requests)
        byApp[request.appId] = (byApp[request.appId] ?? 0) + 1;
      return {
        requests: requests.map(accessRequestOf),
        counts: { total: requests.length, byApp },
      };
    },
    enabled,
  });
}
