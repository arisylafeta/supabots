/**
 * Backwards-compatible facade for encrypted credential Vault primitives.
 * Canonical modules live under `server/src/providers/vault*.ts`.
 */
import { getProviderEntry } from "@openbot/shared/provider-registry";
import type { CredentialInput } from "./providers/vault-crypto";

export {
  createCredential,
  createCredentialAdminService,
  createCredentialStore,
  revokeCredential,
  rotateCredential,
} from "./providers/vault";
export {
  type CredentialAdminService,
  type CredentialExecutor,
  type CredentialInput,
  type CredentialKind,
  CredentialRefusedError,
  type CredentialSecretReader,
  type CredentialStatus,
  type CredentialStatusReader,
  type CredentialStore,
  type CredentialStoreValue,
  CredentialUnusableError,
  decryptCredentialForUse,
  decryptSecret,
  encryptSecret,
  type ModelCredentialSecretReader,
  type ModelKeyName,
  resolveModelApiKey,
  resolveVaultProviderApiKey,
} from "./providers/vault-crypto";

/** Shared parser for admin credential creation/rotation across v1 (`plaintext`) and v2 (`secret`). */
export function parseCredentialInput(
  value: unknown,
  actorUserId: string,
  options: {
    secretField: "plaintext" | "secret";
    defaultMetadata?: boolean;
    modelKey?: { provider: string; keyId: string };
  },
): CredentialInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const provider = typeof raw.provider === "string" ? raw.provider.trim() : "";
  const defaultKeyId =
    raw.kind === "model" && raw.keyId === undefined && provider
      ? options.modelKey?.provider === provider
        ? options.modelKey.keyId
        : (getProviderEntry(provider)?.vaultKeyId ?? `${provider}-api-key`)
      : undefined;
  const keyId =
    defaultKeyId !== undefined
      ? defaultKeyId
      : typeof raw.keyId === "string"
        ? raw.keyId.trim()
        : "";
  const metadata =
    options.defaultMetadata && raw.metadata === undefined ? {} : raw.metadata;
  const plaintext =
    typeof raw[options.secretField] === "string"
      ? (raw[options.secretField] as string)
      : "";
  if (
    (raw.kind !== "model" && raw.kind !== "connector" && raw.kind !== "mcp") ||
    !provider ||
    !keyId ||
    !plaintext ||
    !metadata ||
    typeof metadata !== "object" ||
    Array.isArray(metadata) ||
    Object.getPrototypeOf(metadata) !== Object.prototype
  ) {
    return null;
  }
  return {
    kind: raw.kind,
    provider,
    keyId,
    metadata: metadata as Record<string, unknown>,
    plaintext,
    actorUserId,
  };
}
