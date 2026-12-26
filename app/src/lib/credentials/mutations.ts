import type { QueryClient } from "@tanstack/react-query";
import {
  createCredential,
  revokeCredential,
} from "@/lib/api/domains/passwords";
import { invMut, once } from "@/lib/api/every-page";
import type { CredentialInput as ApiCredentialInput } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { credentialKeys } from "./queries";

const FALLBACK = "Credential operation failed";

export type CredentialInput = Omit<ApiCredentialInput, "kind" | "metadata"> & {
  kind: "model" | "connector";
  metadata: Record<string, string>;
};

export const createCredentialMutationOptions = (qc: QueryClient) =>
  invMut(qc, [credentialKeys.all], (input: CredentialInput) =>
    createCredential(organizationId(), input, once(), { fallback: FALLBACK }),
  );

export const revokeCredentialMutationOptions = (qc: QueryClient) =>
  invMut(qc, [credentialKeys.all], (credentialId: string) =>
    revokeCredential(organizationId(), credentialId, once(), {
      fallback: FALLBACK,
    }),
  );

/** Store an MCP server's token and hand back the credential id (undefined for empty token). */
export async function storeMcpToken(
  serverId: string,
  token?: string,
): Promise<string | undefined> {
  if (!token?.trim()) return undefined;
  return (
    await createCredential(
      organizationId(),
      {
        kind: "mcp",
        provider: serverId,
        keyId: `mcp-${serverId}`,
        secret: token.trim(),
        metadata: { server: serverId },
      },
      once(),
      { fallback: "The token could not be stored." },
    )
  ).id;
}
