import { type QueryClient, queryOptions } from "@tanstack/react-query";
import {
  createHostAccessGrant,
  deleteHostAccessGrant,
  getHostAccess,
  stopHostAccess,
} from "@/lib/api/domains/runtime";
import { invMut, once } from "@/lib/api/every-page";
import type { HostAccessGrant, HostAccessOperation } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";

const ME = "me";

export type HostFolderGrant = Omit<HostAccessGrant, "revoked"> & {
  revoked?: boolean;
  ownerName?: string;
  ownerEmail?: string;
};

export type HostAccessPendingOperation = {
  operationId: string;
  kind?: HostAccessOperation["kind"];
  botId: string;
  actorId?: string;
  displayName?: string;
  writable?: boolean;
  ownerName?: string;
  ownerEmail?: string;
  status?: "pending" | "approved" | "refused";
};

export type HostAccessStatus = {
  connected: boolean;
  /** Whether this runs in Desktop, the only host that can open local folders. Absent reads as yes. */
  desktop?: boolean;
  grants: HostFolderGrant[];
  pending: HostAccessPendingOperation[];
};

export const hostAccessKeys = {
  all: ["host-access"] as const,
  status: () => ["host-access", "status"] as const,
};

export const hostAccessQueryOptions = () =>
  queryOptions({
    queryKey: hostAccessKeys.status(),
    refetchInterval: 2_000,
    queryFn: ({ signal }): Promise<HostAccessStatus> =>
      getHostAccess(organizationId(), ME, {
        signal,
        fallback: "Folder access could not be loaded.",
      }),
  });

export const requestHostFolderGrantMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [hostAccessKeys.all],
    (v: { botId: string }): Promise<unknown> =>
      createHostAccessGrant(organizationId(), ME, { botId: v.botId }, once(), {
        fallback: "The desktop app could not open the folder chooser.",
      }),
    "settled",
  );

export const revokeHostFolderGrantMutationOptions = (qc: QueryClient) =>
  invMut(qc, [hostAccessKeys.all], async (v: { grantId: string }) => {
    await deleteHostAccessGrant(organizationId(), ME, v.grantId, once(), {
      fallback: "Access to that folder could not be revoked.",
    });
  });

export const stopHostAccessMutationOptions = (qc: QueryClient) =>
  invMut(qc, [hostAccessKeys.all], async () => {
    await stopHostAccess(organizationId(), ME, once(), {
      fallback: "Folder access could not be stopped.",
    });
  });
