import { queryOptions } from "@tanstack/react-query";
import { getComputer, listComputers } from "@/lib/api/domains/computers";
import { getBoundaries, replayBoundaries } from "@/lib/api/domains/governance";
import { once } from "@/lib/api/every-page";
import type {
  ComputerStatus as ApiComputerStatus,
  Boundaries,
  BoundaryReplayChange,
  Computer,
} from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";

/** One computer as Admin sees it: a person's, or an isolated Bot's. */
export type ComputerProfile = Omit<Computer, "id">;
/** One computer per person (and per isolated Bot), or one computer every person's Bots share. */
export type ComputerIsolation = "per-person" | "shared";
/** What the list endpoint answers: the computers, and how they are separated. */
export type ComputerFleet = {
  computers: ComputerProfile[];
  isolation?: ComputerIsolation;
};
/** `dry-run` records what it would have refused without refusing it. */
export type PolicyMode = Boundaries["mode"];
export type RuleLabel = { name: string; description: string };
/** The rules a Bot's actions are judged against. */
export type ActionPolicy = Omit<Boundaries, "labels"> & {
  labels?: Record<string, RuleLabel>;
};
/** Where one Bot's computer is in its life, as the server's provider reports it. */
export type ComputerState = "absent" | "starting" | "ready" | "unreachable";
export type ComputerStatus = ApiComputerStatus;
/** One recorded action a candidate policy would decide differently than what happened. */
export type DryRunChange = BoundaryReplayChange;
export type DryRunReport = {
  scanned: number;
  wouldRefuse: number;
  wouldAllow: number;
  unchanged: number;
  /** Capped by the server; the counts cover everything scanned. */
  changes: DryRunChange[];
};

export const computerKeys = {
  all: ["computers"] as const,
  fleet: () => ["computers", "fleet"] as const,
  policy: () => ["computers", "policy"] as const,
  dryRun: (candidate: ActionPolicy) =>
    ["computers", "policy", "dry-run", candidate] as const,
  status: (botId: string) => ["computers", "status", botId] as const,
};

/** One Bot's computer's state, read without waking it (safe to poll while starting). */
export const computerStatusQueryOptions = (botId: string) =>
  queryOptions({
    queryKey: computerKeys.status(botId),
    queryFn: ({ signal }): Promise<ComputerStatus> =>
      getComputer(organizationId(), botId, {
        signal,
        fallback: "Couldn't check the computer.",
      }),
  });

/** Every computer in the organization, and how they are separated (all pages read). */
export const computerFleetQueryOptions = () =>
  queryOptions({
    queryKey: computerKeys.fleet(),
    queryFn: async ({ signal }): Promise<ComputerFleet> => {
      const computers: ComputerProfile[] = [];
      let isolation: ComputerIsolation | undefined;
      let cursor: string | undefined;
      do {
        const page = await listComputers(
          organizationId(),
          { limit: 100, ...(cursor ? { cursor } : {}) },
          { signal, fallback: "The computers could not be listed." },
        );
        computers.push(...page.computers);
        isolation = page.isolation;
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return { computers, ...(isolation ? { isolation } : {}) };
    },
  });

export const actionPolicyQueryOptions = () =>
  queryOptions({
    queryKey: computerKeys.policy(),
    queryFn: ({ signal }): Promise<ActionPolicy> =>
      getBoundaries(organizationId(), {
        signal,
        fallback: "The boundary could not be read.",
      }),
  });

/** What this policy would have decided about recent recorded actions. Writes nothing. */
export const dryRunActionPolicy = (
  candidate: ActionPolicy,
): Promise<DryRunReport> =>
  replayBoundaries(organizationId(), { boundaries: candidate }, once(), {
    fallback: "The rule could not be tested against history.",
  });

/** The dry-run of one candidate as a query, keyed by the candidate itself and never retried. */
export const policyDryRunQueryOptions = (candidate: ActionPolicy) =>
  queryOptions({
    queryKey: computerKeys.dryRun(candidate),
    queryFn: (): Promise<DryRunReport> => dryRunActionPolicy(candidate),
    retry: false,
  });
