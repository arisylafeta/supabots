/**
 * Strangler seam for Wave 4 (`A14`) domain-scoped Hono RPC (`hc<DomainRoutes>`) clients.
 * Centralizes `x-supabots-org` propagation, session credentials/reachability, and RFC-9457 decoding.
 */
import {
  type ClientResponse,
  hc,
  type InferRequestType,
  type InferResponseType,
} from "hono/client";
import { ClientError, withClientName } from "@/lib/client";
import { noteRefusal } from "@/lib/client-version/refusal";
import { noteAnswer, noteNoAnswer } from "@/lib/desktop/reachability";
import { organizationId } from "@/lib/organizations/current";
import { enc, type RequestHeaders } from "./hc-req";
import type { ApiRequestOptions } from "./request";

export {
  type ClientResponse,
  hc,
  type InferRequestType,
  type InferResponseType,
};
export const SUPABOTS_ORG_HEADER = "x-supabots-org";
export type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;
export type ProblemDetails = {
  readonly type?: string;
  readonly title?: string;
  readonly status?: number;
  readonly detail?: string;
  readonly instance?: string;
  readonly code?: string;
  readonly error?: string;
  readonly [extension: string]: unknown;
};
export type DomainClientOptions = {
  readonly fetch?: FetchLike;
  readonly getOrganizationId?: () => string;
  readonly headers?: () => Record<string, string>;
};
export type DomainRequestInit = Omit<RequestInit, "body"> & {
  readonly json?: unknown;
  readonly body?: BodyInit | null;
  readonly fallback?: string;
};
export type HcClientInit = {
  readonly fetch: FetchLike;
  readonly headers: () => Record<string, string>;
};
export type HcCallOpt =
  | { headers?: Record<string, string>; init?: RequestInit }
  | undefined;
export type HcQueryInput = Record<
  string,
  string | number | boolean | undefined
>;
type HcRes = { ok: boolean; status: number; json(): Promise<unknown> };
type HcOkPayload<R> =
  R extends ClientResponse<infer T, 200 | 201 | 202, "json"> ? T : never;
type HcUnwrap<R> = [HcOkPayload<R>] extends [never]
  ? undefined
  : HcOkPayload<R>;

const str = (v: unknown) =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;
const normH = (h?: RequestInit["headers"]): Record<string, string> =>
  h ? Object.fromEntries(new Headers(h).entries()) : {};

export const parseProblemDetails = (value: unknown): ProblemDetails | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as ProblemDetails)
    : null;

export async function decodeProblemDetails(
  response: Pick<Response, "status" | "json">,
  fallback?: string,
): Promise<ClientError> {
  const p = parseProblemDetails(await response.json().catch(() => null));
  return new ClientError(
    str(p?.detail) ??
      str(p?.error) ??
      str(p?.title) ??
      fallback ??
      "That request failed.",
    response.status,
    str(p?.code),
    p ?? undefined,
  );
}

const joinBasePath = (basePath: string, path: string): string => {
  if (/^https?:\/\//.test(path) || !basePath) return path;
  const base = basePath.endsWith("/") ? basePath.slice(0, -1) : basePath;
  return !path ? base : `${base}${path.startsWith("/") ? path : `/${path}`}`;
};

async function clientFetch(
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

function createHcClientInit(options: DomainClientOptions = {}): HcClientInit {
  const transport = options.fetch ?? globalThis.fetch;
  const getOrg = options.getOrganizationId ?? organizationId;
  const headers = (): Record<string, string> => ({
    ...(options.headers ? options.headers() : {}),
    [SUPABOTS_ORG_HEADER]: getOrg(),
  });
  return {
    headers,
    fetch: (input, init) => {
      const merged = new Headers(headers());
      if (init?.headers)
        for (const [k, v] of new Headers(init.headers)) merged.set(k, v);
      const named = withClientName(merged);
      return clientFetch(
        input,
        {
          ...init,
          headers: named instanceof Headers ? named : new Headers(named),
        },
        transport,
      );
    },
  };
}

export const createDomainClientWith = <TClient>(
  basePath: string,
  factory: (basePath: string, init: HcClientInit) => TClient,
  options: DomainClientOptions = {},
): TClient => factory(basePath, createHcClientInit(options));

export function createDomainClient(
  basePath = "",
  options: DomainClientOptions = {},
) {
  const { fetch: domainFetch, headers } = createHcClientInit(options);
  async function request(path: string, init: DomainRequestInit = {}) {
    const { json, fallback, body, headers: callerHeaders, ...rest } = init;
    const finalHeaders = new Headers(callerHeaders);
    let serializedBody = body;
    if (json !== undefined) {
      if (!finalHeaders.has("content-type"))
        finalHeaders.set("content-type", "application/json");
      serializedBody = JSON.stringify(json);
    }
    const res = await domainFetch(joinBasePath(basePath, path), {
      ...rest,
      headers: finalHeaders,
      body: serializedBody,
    });
    if (!res.ok) throw await decodeProblemDetails(res, fallback);
    return res;
  }
  async function json<T>(path: string, init: DomainRequestInit = {}) {
    const res = await request(path, init);
    if (res.status === 204) return undefined as T;
    try {
      return (await res.json()) as T;
    } catch {
      throw new ClientError(
        init.fallback ?? "That request failed.",
        res.status,
      );
    }
  }
  return { basePath, fetch: domainFetch, headers, request, json };
}

export const meHc = <TClient>(
  factory: (basePath: string, init: HcClientInit) => TClient,
  options?: ApiRequestOptions,
): TClient =>
  factory("/api/v2/people/me", {
    fetch: (input, init) => clientFetch(input, init),
    headers: () => normH(options?.headers),
  });

export function hcCallOpts(
  headers?: RequestHeaders,
  options?: ApiRequestOptions,
): HcCallOpt {
  const clean = Object.fromEntries(
    Object.entries(headers ?? {}).filter(
      (e): e is [string, string] => e[1] !== undefined,
    ),
  );
  const hasHdr = Object.keys(clean).length > 0;
  if (!hasHdr && !options?.signal) return undefined;
  return {
    ...(hasHdr ? { headers: clean } : {}),
    ...(options?.signal ? { init: { signal: options.signal } } : {}),
  };
}

export const hcQuery = (params?: HcQueryInput): Record<string, string> =>
  Object.fromEntries(
    Object.entries(params ?? {})
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, String(v)]),
  );

export async function readHcAs<T>(
  call: Promise<HcRes>,
  fallback?: string,
): Promise<T> {
  const res = await call;
  if (!res.ok) throw await decodeProblemDetails(res, fallback);
  return (res.status === 204 ? undefined : await res.json()) as T;
}
export const readHc = <R extends HcRes>(call: Promise<R>, fallback?: string) =>
  readHcAs<HcUnwrap<R>>(call, fallback);

/** Concise typed factory over `hc<DomainRoutes>` preserving end-to-end InferResponseType. */
export function hcFactory<C>(make: (base: string, init: HcClientInit) => C) {
  type O = ApiRequestOptions;
  type H = RequestHeaders;
  type Q = Record<string, string>;
  const c = (org: string, o?: O) =>
    createDomainClientWith(`/api/v2/organizations/${enc(org)}`, make, {
      getOrganizationId: () => org,
      headers: () => normH(o?.headers),
    });
  const call = <A extends unknown[], R extends HcRes>(
    f: (x: C, ...a: A) => Promise<R>,
  ) => {
    const run = (org: string, o: O | undefined, ...a: A) =>
      readHc(f(c(org, o), ...a), o?.fallback);
    return run;
  };
  const callAs =
    <T>() =>
    <A extends unknown[]>(f: (x: C, ...a: A) => Promise<HcRes>) =>
    (org: string, o: O | undefined, ...a: A) =>
      readHcAs<T>(f(c(org, o), ...a), o?.fallback);
  return {
    g0:
      <R extends HcRes>(f: (x: C) => Promise<R>) =>
      (org: string, o?: O) =>
        call(f)(org, o),
    g1:
      <R extends HcRes>(f: (x: C, a: string) => Promise<R>) =>
      (org: string, a: string, o?: O) =>
        call(f)(org, o, a),
    g2:
      <R extends HcRes>(f: (x: C, a: string, b: string) => Promise<R>) =>
      (org: string, a: string, b: string, o?: O) =>
        call(f)(org, o, a, b),
    q0:
      <R extends HcRes>(f: (x: C, q: Q) => Promise<R>) =>
      (org: string, p?: HcQueryInput, o?: O) =>
        call(f)(org, o, hcQuery(p)),
    q1:
      <R extends HcRes>(f: (x: C, a: string, q: Q) => Promise<R>) =>
      (org: string, a: string, p?: HcQueryInput, o?: O) =>
        call(f)(org, o, a, hcQuery(p)),
    a0:
      <R extends HcRes>(f: (x: C, h: HcCallOpt) => Promise<R>) =>
      (org: string, h: H, o?: O) =>
        call(f)(org, o, hcCallOpts(h, o)),
    a1:
      <R extends HcRes>(f: (x: C, a: string, h: HcCallOpt) => Promise<R>) =>
      (org: string, a: string, h: H, o?: O) =>
        call(f)(org, o, a, hcCallOpts(h, o)),
    a2:
      <R extends HcRes>(
        f: (x: C, a: string, b: string, h: HcCallOpt) => Promise<R>,
      ) =>
      (org: string, a: string, b: string, h: H, o?: O) =>
        call(f)(org, o, a, b, hcCallOpts(h, o)),
    b0:
      <B, R extends HcRes>(f: (x: C, body: B, h: HcCallOpt) => Promise<R>) =>
      (org: string, body: B, h: H, o?: O) =>
        call(f)(org, o, body, hcCallOpts(h, o)),
    b1:
      <B, R extends HcRes>(
        f: (x: C, a: string, body: B, h: HcCallOpt) => Promise<R>,
      ) =>
      (org: string, a: string, body: B, h: H, o?: O) =>
        call(f)(org, o, a, body, hcCallOpts(h, o)),
    b2:
      <B, R extends HcRes>(
        f: (x: C, a: string, b: string, body: B, h: HcCallOpt) => Promise<R>,
      ) =>
      (org: string, a: string, b: string, body: B, h: H, o?: O) =>
        call(f)(org, o, a, b, body, hcCallOpts(h, o)),
    as1:
      <T>(f: (x: C, a: string) => Promise<HcRes>) =>
      (org: string, a: string, o?: O) =>
        callAs<T>()(f)(org, o, a),
    asQ0:
      <T>(f: (x: C, q: Q) => Promise<HcRes>) =>
      (org: string, p?: HcQueryInput, o?: O) =>
        callAs<T>()(f)(org, o, hcQuery(p)),
    asQ1:
      <T>(f: (x: C, a: string, q: Q) => Promise<HcRes>) =>
      (org: string, a: string, p?: HcQueryInput, o?: O) =>
        callAs<T>()(f)(org, o, a, hcQuery(p)),
    asA0:
      <T>(f: (x: C, h: HcCallOpt) => Promise<HcRes>) =>
      (org: string, h: H, o?: O) =>
        callAs<T>()(f)(org, o, hcCallOpts(h, o)),
    asA1:
      <T>(f: (x: C, a: string, h: HcCallOpt) => Promise<HcRes>) =>
      (org: string, a: string, h: H, o?: O) =>
        callAs<T>()(f)(org, o, a, hcCallOpts(h, o)),
    asB0:
      <B, T>(f: (x: C, body: B, h: HcCallOpt) => Promise<HcRes>) =>
      (org: string, body: B, h: H, o?: O) =>
        callAs<T>()(f)(org, o, body, hcCallOpts(h, o)),
    asB1:
      <B, T>(f: (x: C, a: string, body: B, h: HcCallOpt) => Promise<HcRes>) =>
      (org: string, a: string, body: B, h: H, o?: O) =>
        callAs<T>()(f)(org, o, a, body, hcCallOpts(h, o)),
  };
}

export * from "./hc-req";
