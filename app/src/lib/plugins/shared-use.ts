import {
  mutationOptions,
  type QueryClient,
  queryOptions,
} from "@tanstack/react-query";
import {
  approveSharedUseRequest,
  createSharedUseRequest,
  declineSharedUseRequest,
  getBotSharedUse,
  listSharedUseRequests,
} from "@/lib/api/domains/bot-grants";
import { allPages, invMut, once } from "@/lib/api/every-page";
import type {
  SharedUseApproval as ApiSharedUseApproval,
  SharedUseRequest as ApiSharedUseRequest,
  BotSharedApp,
  SharedUseMember,
} from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { teamName } from "@/lib/teams/names";
/** A person by id, a team by id, or a directory group by its name: the API's own member. */
export type ApprovalMember = SharedUseMember;
/** An audience for a Bot's use of a shared account: the API's `SharedUseApproval`. */
export type SharedUseApproval = ApiSharedUseApproval;
export type SharedUseRequestReason = ApiSharedUseRequest["reason"];
export type SharedUseRequest = ApiSharedUseRequest;
export type BotSharedApps = {
  apps: BotSharedApp[];
  pending: SharedUseRequest[];
};

/* Under ["approvals"], so the inbox's own refresh covers these too. */
export const sharedUseKeys = {
  requests: () => ["approvals", "shared-use"] as const,
  bot: (botId: string) => ["approvals", "shared-use", "bot", botId] as const,
};

export const sharedUseRequestsQueryOptions = (enabled: boolean) =>
  queryOptions({
    queryKey: sharedUseKeys.requests(),
    queryFn: ({ signal }): Promise<SharedUseRequest[]> =>
      allPages("sharedUseRequests", (p) =>
        listSharedUseRequests(organizationId(), p, {
          signal,
          fallback: "Couldn't load shared account requests.",
        }),
      ),
    enabled,
    refetchInterval: 10_000,
  });

export const botSharedAppsQueryOptions = (botId: string) =>
  queryOptions({
    queryKey: sharedUseKeys.bot(botId),
    queryFn: ({ signal }): Promise<BotSharedApps> =>
      getBotSharedUse(organizationId(), botId, {
        signal,
        fallback: "Couldn't load this Bot's shared apps.",
      }),
  });

export const decideSharedUseMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [["approvals"]],
    ({ id, decision }: { id: string; decision: "approve" | "decline" }) =>
      (decision === "approve"
        ? approveSharedUseRequest
        : declineSharedUseRequest)(organizationId(), id, once(), {
        fallback: "Couldn't save that decision.",
      }),
    "settled",
  );

export const requestSharedUseMutationOptions = (qc: QueryClient) =>
  mutationOptions({
    mutationFn: (body: {
      botId: string;
      serverId: string;
      reason: "publish" | "trigger";
    }) =>
      createSharedUseRequest(organizationId(), body, once(), {
        fallback: "Couldn't send the request.",
      }),
    onSettled: (_data, _error, body) =>
      qc.invalidateQueries({ queryKey: sharedUseKeys.bot(body.botId) }),
  });

/** Whether an approval names a team, so its reader needs the organization's teams to say which. */
export function approvalNamesTeam(
  approval: SharedUseApproval | null | undefined,
): boolean {
  return (
    approval?.audience === "people" &&
    approval.members.some((member) => member.kind === "team")
  );
}

/** Whether an approval is for named teams and people and names nobody, which covers no one. */
export function approvalNamesNobody(approval: SharedUseApproval): boolean {
  return approval.audience === "people" && approval.members.length === 0;
}

/**
 * Who an approval covers, in a line. A team is called by its name, looked up in the organization's
 * `teams`, never by its id: one that is not among them has been deleted since and says so. Before
 * the teams have arrived the line says how many teams, which is all it knows. Directory groups and
 * people read as they always have.
 */
export function describeApproval(
  approval: SharedUseApproval,
  teams?: readonly { id: string; name: string }[],
): string {
  const outside = approval.outsideInput ? ", and outside input" : "";
  if (approval.audience === "owner") return `Only its owner${outside}`;
  if (approval.audience === "team") return `Everyone${outside}`;
  const teamIds = approval.members
    .filter((member) => member.kind === "team")
    .map((member) => member.value);
  const known = teams
    ? teamIds
        .filter((id) => teams.some((team) => team.id === id))
        .map((id) => teamName(teams, id))
    : [];
  const gone = teams ? teamIds.length - known.length : 0;
  const groups = approval.members
    .filter((member) => member.kind === "group")
    .map((member) => member.value);
  const people = approval.members.filter(
    (member) => member.kind === "user",
  ).length;
  const parts = [
    ...(teams === undefined && teamIds.length
      ? [`${teamIds.length} ${teamIds.length === 1 ? "team" : "teams"}`]
      : []),
    ...(known.length
      ? [`the team${known.length > 1 ? "s" : ""} ${known.join(", ")}`]
      : []),
    ...(gone === 1 ? ["a team that no longer exists"] : []),
    ...(gone > 1 ? [`${gone} teams that no longer exist`] : []),
    ...(groups.length
      ? [`the group${groups.length > 1 ? "s" : ""} ${groups.join(", ")}`]
      : []),
    ...(people ? [`${people} ${people === 1 ? "person" : "people"}`] : []),
  ];
  const last = parts.pop();
  const named =
    last === undefined
      ? "Nobody named"
      : parts.length
        ? `${parts.join(", ")} and ${last}`
        : last;
  return `${named.charAt(0).toUpperCase()}${named.slice(1)}${outside}`;
}
