/**
 * Strangler seam for Wave 4 (`A14`) domain-scoped Hono RPC (`hc<DomainRoutes>`) clients.
 * Centralizes per-request `x-supabots-org` propagation, session credentials/reachability tracking,
 * and RFC-9457 Problem Details decoding into `ClientError`.
 */
import { ClientError, withClientName } from "@/lib/client";
import { noteRefusal } from "@/lib/client-version/refusal";
import { noteAnswer, noteNoAnswer } from "@/lib/desktop/reachability";
import { organizationId } from "@/lib/organizations/current";

export const SUPABOTS_ORG_HEADER = "x-supabots-org";
export type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export interface ProblemDetails {
  readonly type?: string;
  readonly title?: string;
  readonly status?: number;
  readonly detail?: string;
  readonly instance?: string;
  readonly code?: string;
  readonly error?: string;
  readonly [extension: string]: unknown;
}

export interface DomainClientOptions {
  readonly fetch?: FetchLike;
  readonly getOrganizationId?: () => string;
  readonly headers?: () => Record<string, string>;
}

export interface DomainRequestInit extends Omit<RequestInit, "body"> {
  readonly json?: unknown;
  readonly body?: BodyInit | null;
  readonly fallback?: string;
}

export interface HcClientInit {
  readonly fetch: FetchLike;
  readonly headers: () => Record<string, string>;
}

export interface DomainClient {
  readonly basePath: string;
  readonly fetch: FetchLike;
  readonly headers: () => Record<string, string>;
  request(path: string, init?: DomainRequestInit): Promise<Response>;
  json<T>(path: string, init?: DomainRequestInit): Promise<T>;
}

const str = (v: unknown) =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

export function parseProblemDetails(value: unknown): ProblemDetails | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as ProblemDetails)
    : null;
}

export async function decodeProblemDetails(
  response: Response,
  fallback?: string,
): Promise<ClientError> {
  const problem = parseProblemDetails(await response.json().catch(() => null));
  const msg =
    str(problem?.detail) ??
    str(problem?.error) ??
    str(problem?.title) ??
    fallback ??
    "That request failed.";
  return new ClientError(
    msg,
    response.status,
    str(problem?.code),
    problem ?? undefined,
  );
}

function joinBasePath(basePath: string, path: string): string {
  if (/^https?:\/\//.test(path) || !basePath) return path;
  const base = basePath.endsWith("/") ? basePath.slice(0, -1) : basePath;
  return !path ? base : `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

export async function clientFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
  transport: FetchLike = globalThis.fetch,
): Promise<Response> {
  let response: Response;
  try {
    response = await transport(input, {
      ...init,
      headers: withClientName(init.headers),
      credentials: "include",
    });
  } catch (error) {
    noteNoAnswer(error);
    throw error;
  }
  const noted = noteAnswer(response);
  if (response.status === 502) await noted;
  if (response.status === 400) await noteRefusal(response);
  return response;
}

export function createHcClientInit(
  options: DomainClientOptions = {},
): HcClientInit {
  const transport = options.fetch ?? globalThis.fetch;
  const getOrg = options.getOrganizationId ?? organizationId;
  const headers = (): Record<string, string> => ({
    ...(options.headers ? options.headers() : {}),
    [SUPABOTS_ORG_HEADER]: getOrg(),
  });
  const wrappedFetch: FetchLike = (input, init) => {
    const merged = new Headers(headers());
    if (init?.headers)
      new Headers(init.headers).forEach((v, k) => {
        merged.set(k, v);
      });
    const named = withClientName(merged);
    return clientFetch(
      input,
      {
        ...init,
        headers: named instanceof Headers ? named : new Headers(named),
      },
      transport,
    );
  };
  return { fetch: wrappedFetch, headers };
}

export function createDomainClientWith<TClient>(
  basePath: string,
  factory: (basePath: string, init: HcClientInit) => TClient,
  options: DomainClientOptions = {},
): TClient {
  return factory(basePath, createHcClientInit(options));
}

export function createDomainClient(
  basePath = "",
  options: DomainClientOptions = {},
): DomainClient {
  const { fetch: domainFetch, headers } = createHcClientInit(options);
  async function request(
    path: string,
    init: DomainRequestInit = {},
  ): Promise<Response> {
    const { json, fallback, body, headers: callerHeaders, ...rest } = init;
    const finalHeaders = new Headers(callerHeaders);
    let serializedBody = body;
    if (json !== undefined) {
      if (!finalHeaders.has("content-type"))
        finalHeaders.set("content-type", "application/json");
      serializedBody = JSON.stringify(json);
    }
    const response = await domainFetch(joinBasePath(basePath, path), {
      ...rest,
      headers: finalHeaders,
      body: serializedBody,
    });
    if (!response.ok) throw await decodeProblemDetails(response, fallback);
    return response;
  }
  async function json<T>(
    path: string,
    init: DomainRequestInit = {},
  ): Promise<T> {
    const response = await request(path, init);
    if (response.status === 204) return undefined as T;
    try {
      return (await response.json()) as T;
    } catch {
      throw new ClientError(
        init.fallback ?? "That request failed.",
        response.status,
      );
    }
  }
  return { basePath, fetch: domainFetch, headers, request, json };
}

export * from "./hc-req";
