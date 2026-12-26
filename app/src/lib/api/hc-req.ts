import { hc } from "hono/client";
import { type ApiRequestOptions, apiRequest } from "./request";

/** Canonical zero-codegen Hono `hc` + HTTP boundary for the web app. */
export type RequestHeaders = Record<string, string | undefined>;
type M = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type O = ApiRequestOptions;
type H = RequestHeaders;
type Id = string | number;
type Q = object;

export type Pg<K extends string, T> = Record<K, T[]> & {
  nextCursor: string | null;
};
export type Wr<K extends string, T> = Record<K, T>;
export type Cp = { cursor?: string; limit?: number };
export { hc };

export const enc = (v: Id): string => encodeURIComponent(String(v));

function withQuery(base: string, params?: Q): string {
  if (!params) return base;
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue;
    for (const item of Array.isArray(v) ? v : [v]) {
      if (item !== undefined)
        search.append(k, item === null ? "null" : String(item));
    }
  }
  const qs = search.toString();
  return qs ? `${base}?${qs}` : base;
}

export const orgUrl = (org: string, path: string, params?: Q) =>
  withQuery(`/api/v2/organizations/${enc(org)}${path}`, params);
export const meUrl = (path: string, params?: Q) =>
  withQuery(`/api/v2/people/me${path}`, params);

function mergeHeaders(
  base: Record<string, string>,
  extra?: H,
  opt?: RequestInit["headers"],
) {
  const out = new Headers(base);
  if (extra)
    for (const [k, v] of Object.entries(extra))
      if (v !== undefined) out.set(k, v);
  if (opt)
    new Headers(opt).forEach((v, k) => {
      out.set(k, v);
    });
  return Object.fromEntries(out.entries());
}

export function hcReq<T>(
  method: M,
  url: string,
  cfg?: { body?: unknown; headers?: H; options?: O },
): Promise<T> {
  const hasBody = cfg?.body !== undefined;
  const headers = mergeHeaders(
    hasBody ? { "Content-Type": "application/json" } : {},
    cfg?.headers,
    cfg?.options?.headers,
  );
  return apiRequest<T>(url, {
    ...cfg?.options,
    method,
    ...(Object.keys(headers).length ? { headers } : {}),
    ...(hasBody ? { body: JSON.stringify(cfg.body) } : {}),
  });
}

const p1s = (a: string, x: Id, b = "") => `${a}/${enc(x)}${b}`;
const p2s = (a: string, x: Id, b: string, y: Id, c = "") =>
  `${a}/${enc(x)}${b}/${enc(y)}${c}`;
const p3s = (a: string, x: Id, b: string, y: Id, c: string, z: Id, d = "") =>
  `${a}/${enc(x)}${b}/${enc(y)}${c}/${enc(z)}${d}`;

export const g0 =
  <T>(p: string) =>
  (org: string, options?: O) =>
    hcReq<T>("GET", orgUrl(org, p), { options });
export const q0 =
  <T, P extends Q = Cp>(p: string) =>
  (org: string, params?: P, options?: O) =>
    hcReq<T>("GET", orgUrl(org, p, params), { options });
export const qr0 =
  <T, P extends Q>(p: string) =>
  (org: string, params: P, options?: O) =>
    hcReq<T>("GET", orgUrl(org, p, params), { options });
export const g1 =
  <T>(a: string, b = "") =>
  (org: string, x: Id, options?: O) =>
    hcReq<T>("GET", orgUrl(org, p1s(a, x, b)), { options });
export const q1 =
  <T, P extends Q = Cp>(a: string, b = "") =>
  (org: string, x: Id, params?: P, options?: O) =>
    hcReq<T>("GET", orgUrl(org, p1s(a, x, b), params), { options });
export const qr1 =
  <T, P extends Q>(a: string, b = "") =>
  (org: string, x: Id, params: P, options?: O) =>
    hcReq<T>("GET", orgUrl(org, p1s(a, x, b), params), { options });
export const g2 =
  <T>(a: string, b: string, c = "") =>
  (org: string, x: Id, y: Id, options?: O) =>
    hcReq<T>("GET", orgUrl(org, p2s(a, x, b, y, c)), { options });
export const q2 =
  <T, P extends Q = Cp>(a: string, b: string, c = "") =>
  (org: string, x: Id, y: Id, params?: P, options?: O) =>
    hcReq<T>("GET", orgUrl(org, p2s(a, x, b, y, c), params), { options });

export const h0 =
  <T = void>(m: M, p: string) =>
  (org: string, headers: H, options?: O) =>
    hcReq<T>(m, orgUrl(org, p), { headers, options });
export const h1 =
  <T = void>(m: M, a: string, b = "") =>
  (org: string, x: Id, headers: H, options?: O) =>
    hcReq<T>(m, orgUrl(org, p1s(a, x, b)), { headers, options });
export const h2 =
  <T = void>(m: M, a: string, b: string, c = "") =>
  (org: string, x: Id, y: Id, headers: H, options?: O) =>
    hcReq<T>(m, orgUrl(org, p2s(a, x, b, y, c)), { headers, options });
export const h3 =
  <T = void>(m: M, a: string, b: string, c: string, d = "") =>
  (org: string, x: Id, y: Id, z: Id, headers: H, options?: O) =>
    hcReq<T>(m, orgUrl(org, p3s(a, x, b, y, c, z, d)), { headers, options });
export const hq0 =
  <T = void, P extends Q = Q>(m: M, p: string) =>
  (org: string, headers: H, params?: P, options?: O) =>
    hcReq<T>(m, orgUrl(org, p, params), { headers, options });
export const hq1 =
  <T = void, P extends Q = Q>(m: M, a: string, b = "") =>
  (org: string, x: Id, headers: H, params?: P, options?: O) =>
    hcReq<T>(m, orgUrl(org, p1s(a, x, b), params), { headers, options });
export const hq2 =
  <T = void, P extends Q = Q>(m: M, a: string, b: string, c = "") =>
  (org: string, x: Id, y: Id, headers: H, params?: P, options?: O) =>
    hcReq<T>(m, orgUrl(org, p2s(a, x, b, y, c), params), { headers, options });

export const b0 =
  <B, T = void>(m: M, p: string) =>
  (org: string, body: B, headers: H, options?: O) =>
    hcReq<T>(m, orgUrl(org, p), { body, headers, options });
export const b1 =
  <B, T = void>(m: M, a: string, b = "") =>
  (org: string, x: Id, body: B, headers: H, options?: O) =>
    hcReq<T>(m, orgUrl(org, p1s(a, x, b)), { body, headers, options });
export const b2 =
  <B, T = void>(m: M, a: string, b: string, c = "") =>
  (org: string, x: Id, y: Id, body: B, headers: H, options?: O) =>
    hcReq<T>(m, orgUrl(org, p2s(a, x, b, y, c)), { body, headers, options });
export const o1 =
  <B, T = void>(m: M, a: string, b = "") =>
  (org: string, x: Id, headers: H, body?: B, options?: O) =>
    hcReq<T>(m, orgUrl(org, p1s(a, x, b)), { body, headers, options });
export const o2 =
  <B, T = void>(m: M, a: string, b: string, c = "") =>
  (org: string, x: Id, y: Id, headers: H, body?: B, options?: O) =>
    hcReq<T>(m, orgUrl(org, p2s(a, x, b, y, c)), { body, headers, options });

export const p0 = <B, T = void>(p: string) => b0<B, T>("POST", p);
export const p1 = <B, T = void>(a: string, b = "") => b1<B, T>("POST", a, b);
export const p2 = <B, T = void>(a: string, b: string, c = "") =>
  b2<B, T>("POST", a, b, c);
export const u0 = <B, T = void>(p: string) => b0<B, T>("PUT", p);
export const u1 = <B, T = void>(a: string, b = "") => b1<B, T>("PUT", a, b);
export const u2 = <B, T = void>(a: string, b: string, c = "") =>
  b2<B, T>("PUT", a, b, c);
export const k0 = <B, T = void>(p: string) => b0<B, T>("PATCH", p);
export const k1 = <B, T = void>(a: string, b = "") => b1<B, T>("PATCH", a, b);
export const k2 = <B, T = void>(a: string, b: string, c = "") =>
  b2<B, T>("PATCH", a, b, c);
export const d1 = <T = void>(a: string, b = "") => h1<T>("DELETE", a, b);
export const d2 = <T = void>(a: string, b: string, c = "") =>
  h2<T>("DELETE", a, b, c);
export const x1 = <T = void>(a: string, b = "") => h1<T>("POST", a, b);
export const x2 = <T = void>(a: string, b: string, c = "") =>
  h2<T>("POST", a, b, c);
export const mq0 =
  <T, P extends Q = Cp>(p: string) =>
  (params?: P, options?: O) =>
    hcReq<T>("GET", meUrl(p, params), { options });
export const mb0 =
  <B, T = void>(m: M, p: string) =>
  (body: B, headers: H, options?: O) =>
    hcReq<T>(m, meUrl(p), { body, headers, options });

export function hcForm<T>(
  method: "POST" | "PUT" | "PATCH",
  url: string,
  fields: Record<string, Blob | string | undefined | null>,
  headers?: H,
  options?: O,
): Promise<T> {
  const formData = new FormData();
  for (const [k, v] of Object.entries(fields))
    if (v != null) formData.append(k, v);
  const merged = mergeHeaders({}, headers, options?.headers);
  return apiRequest<T>(url, {
    ...options,
    method,
    ...(Object.keys(merged).length ? { headers: merged } : {}),
    body: formData,
  });
}
