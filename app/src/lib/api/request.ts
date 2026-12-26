import { clientRequest } from "@/lib/client";

/** Optional overrides for typed API requests (error fallback message, raw response hook). */
export type ApiRequestOptions = RequestInit & {
  fallback?: string;
  onResponse?: (response: Response) => void;
};

const TEXT_ANSWERS = ["text/csv"];

export { organizationId } from "@/lib/organizations/current";
export const DEPLOYMENT_ORGANIZATION = "default";

/** Fresh idempotency key (uses `getRandomValues` so plain-HTTP self-hosted installs work). */
export function idempotencyKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function apiRequest<T>(
  url: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const { fallback, onResponse, ...init } = options;
  const response = await clientRequest(url, init, fallback);
  onResponse?.(response);
  if (response.status === 204) return undefined as T;
  const type = response.headers.get("content-type") ?? "";
  if (TEXT_ANSWERS.some((answer) => type.startsWith(answer)))
    return (await response.text()) as T;
  const body = (await response.json().catch(() => null)) as unknown;
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new Error(fallback ?? "That request failed.");
  return body as T;
}
