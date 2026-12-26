import type { Context, MiddlewareHandler } from "hono";
import { createFactory } from "hono/factory";
import type { BlankInput } from "hono/types";
import type {
  ClientErrorStatusCode,
  ServerErrorStatusCode,
} from "hono/utils/http-status";
import { z } from "zod";
import type { AppVariables } from "../auth/types";
import {
  describeRoute,
  type RouteInput,
  type RouteOpenApiMeta,
} from "./openapi";
import { cursorQuerySchema, pageSchema } from "./schemas/common";

/** Layer 3 Organization-Scoped Transport Helpers — ZERO `db/` or `drizzle-orm` imports. */
export const DEFAULT_ORGANIZATION_ID = "default";
export interface OrgEnv {
  Variables: AppVariables & { organizationId?: string };
}
export type ProblemStatusCode = ClientErrorStatusCode | ServerErrorStatusCode;
export type OrgContext = Context<OrgEnv, string, BlankInput>;
export const orgFactory = createFactory<OrgEnv>();

const humanizeOp = (id: string) => {
  const s = id.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

type TagOpExtra<
  Q extends z.ZodType | undefined,
  Req extends z.ZodType | undefined,
> = Omit<
  RouteOpenApiMeta<Q, Req>,
  "operationId" | "summary" | "tag" | "querySchema" | "requestBodySchema"
> & {
  summary?: string;
  querySchema?: Q;
  requestBodySchema?: Req;
  q?: Q;
  req?: Req;
  res?: z.ZodType;
  status?: number;
};

type OpMw<
  Q extends z.ZodType | undefined = undefined,
  Req extends z.ZodType | undefined = undefined,
> = MiddlewareHandler<OrgEnv, string, RouteInput<Q, Req>, never>;

interface TagOpFn {
  (operationId: string, status?: number): OpMw;
  (operationId: string, res: z.ZodType): OpMw;
  <Req extends z.ZodType>(
    operationId: string,
    req: Req,
    res: z.ZodType,
  ): OpMw<undefined, Req>;
  <Req extends z.ZodType>(
    operationId: string,
    status: number,
    req: Req,
    res?: z.ZodType,
  ): OpMw<undefined, Req>;
  <
    Q extends z.ZodType | undefined = undefined,
    Req extends z.ZodType | undefined = undefined,
  >(
    operationId: string,
    extra: TagOpExtra<Q, Req>,
  ): OpMw<Q, Req>;
  list: {
    <Q extends z.ZodType = typeof cursorQuerySchema>(
      operationId: string,
      res: z.ZodType,
      q?: Q,
    ): OpMw<Q>;
    <Q extends z.ZodType = typeof cursorQuerySchema>(
      operationId: string,
      key: string,
      item: z.ZodType,
      q?: Q,
    ): OpMw<Q>;
  };
}

export function tagOp(tag: string): TagOpFn {
  function fn(
    operationId: string,
    a?:
      | number
      | z.ZodType
      | TagOpExtra<z.ZodType | undefined, z.ZodType | undefined>,
    b?: z.ZodType,
    c?: z.ZodType,
  ): MiddlewareHandler<OrgEnv, string, BlankInput, never> {
    const base = { operationId, summary: humanizeOp(operationId), tag };
    if (a === undefined) return describeRoute<OrgEnv>(base);
    if (typeof a === "number")
      return describeRoute<OrgEnv, undefined, z.ZodType | undefined>({
        ...base,
        responseStatus: a,
        ...(b ? { requestBodySchema: b } : {}),
        ...(c ? { responseSchema: c } : {}),
      });
    if (a instanceof z.ZodType)
      return describeRoute<OrgEnv, undefined, z.ZodType | undefined>({
        ...base,
        ...(b
          ? { requestBodySchema: a, responseSchema: b }
          : { responseSchema: a }),
      });
    const { q, req, res, status, ...rest } = a;
    return describeRoute<OrgEnv, z.ZodType | undefined, z.ZodType | undefined>({
      ...base,
      ...rest,
      ...(q ? { querySchema: q } : {}),
      ...(req ? { requestBodySchema: req } : {}),
      ...(res ? { responseSchema: res } : {}),
      ...(status !== undefined ? { responseStatus: status } : {}),
    });
  }
  const list = (
    operationId: string,
    a: z.ZodType | string,
    b?: z.ZodType,
    c?: z.ZodType,
  ) =>
    describeRoute<OrgEnv, z.ZodType>({
      operationId,
      summary: humanizeOp(operationId),
      tag,
      querySchema: (typeof a === "string" ? c : b) ?? cursorQuerySchema,
      responseSchema:
        typeof a === "string" ? pageSchema(a, b ?? z.unknown()) : a,
    });
  return Object.assign(fn as TagOpFn, { list: list as TagOpFn["list"] });
}

const TITLES: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  409: "Conflict",
  410: "Gone",
  413: "Payload Too Large",
  415: "Unsupported Media Type",
  422: "Unprocessable Entity",
  429: "Too Many Requests",
  500: "Internal Server Error",
  501: "Not Implemented",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
};

export interface ProblemDetails {
  readonly type: string;
  readonly title: string;
  readonly status: number;
  readonly detail: string;
  readonly code?: string;
}

export function problem<S extends ProblemStatusCode>(
  context: Context,
  status: S,
  detail: string,
  options:
    | {
        readonly type?: string;
        readonly title?: string;
        readonly code?: string;
        readonly extra?: Record<string, unknown>;
      }
    | string = {},
) {
  const opt = typeof options === "string" ? { code: options } : options;
  const payload: ProblemDetails = {
    type: opt.type ?? "about:blank",
    title: opt.title ?? TITLES[status] ?? "Error",
    status,
    detail,
    ...(opt.code ? { code: opt.code } : {}),
  };
  if (opt.extra) Object.assign(payload, opt.extra);
  return context.json(payload, status, {
    "content-type": "application/problem+json; charset=utf-8",
  });
}

export const page = <K extends string, T>(
  c: OrgContext,
  key: K,
  items: T[],
  nextCursor: string | null = null,
) =>
  c.json(
    { [key]: items, nextCursor } as Record<K, T[]> & {
      nextCursor: string | null;
    },
    200,
  );

export const badRequest = (c: OrgContext, detail: string, code?: string) =>
  problem(c, 400, detail, code ? { code } : {});
export const notFound = (c: OrgContext, detail: string, code?: string) =>
  problem(c, 404, detail, code ? { code } : {});
export const requireOrgAdmin = (
  c: OrgContext,
  detail = "Only an admin can do this.",
) =>
  c.var.actor.role === "admin"
    ? null
    : problem(c, 403, detail, { code: "admin_only" });

export const adminOnly =
  (
    detail?: string,
  ): MiddlewareHandler<
    OrgEnv,
    string,
    BlankInput,
    ReturnType<typeof problem<403>>
  > =>
  async (c, next) =>
    requireOrgAdmin(c, detail) ?? (await next());

export const notAvailable = <S extends ProblemStatusCode = 501>(
  context: Context,
  detail: string,
  code = "not_available",
  status: S = 501 as S,
) => problem(context, status, detail, { code });

export async function toProblemResponse(context: Context, response: Response) {
  const status = (
    response.status >= 400 && response.status <= 599 ? response.status : 500
  ) as ProblemStatusCode;
  const parsed: unknown = await response
    .clone()
    .json()
    .catch(() => null);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const {
      error,
      detail,
      type,
      title,
      status: _s,
      code,
      ...extra
    } = parsed as Record<string, unknown>;
    return problem(
      context,
      status,
      typeof detail === "string"
        ? detail
        : typeof error === "string"
          ? error
          : (TITLES[status] ?? "Request failed."),
      {
        type: typeof type === "string" ? type : "about:blank",
        title: typeof title === "string" ? title : undefined,
        code: typeof code === "string" ? code : undefined,
        extra,
      },
    );
  }
  const text = await response.text().catch(() => "");
  return problem(
    context,
    status,
    text.trim() || TITLES[status] || "Request failed.",
  );
}

export function createOrgRequireUser(
  requireUser: MiddlewareHandler<{ Variables: AppVariables }>,
): MiddlewareHandler<OrgEnv> {
  return async (c, next) => {
    const res = await requireUser(c, next);
    if (res instanceof Response && res.status >= 400)
      return toProblemResponse(c, res);
    if (
      c.res &&
      c.res.status >= 400 &&
      !(c.res.headers.get("content-type") ?? "").includes(
        "application/problem+json",
      )
    )
      c.res = await toProblemResponse(c, c.res);
    return res;
  };
}

export const resolveOrganization: MiddlewareHandler<OrgEnv> = async (
  c,
  next,
) => {
  if (c.req.param("organizationId") !== DEFAULT_ORGANIZATION_ID)
    return notFound(c, "Organization not found.", "organization_not_found");
  c.set("organizationId", DEFAULT_ORGANIZATION_ID);
  return next();
};

export function resolvePersonId(
  c: OrgContext,
  rawPersonId: string,
  options: { selfOnly?: boolean } = {},
) {
  const personId = rawPersonId === "me" ? c.var.actor.id : rawPersonId;
  return options.selfOnly && personId !== c.var.actor.id
    ? {
        ok: false as const,
        response: problem(
          c,
          403,
          "You can only access your own settings and personal resources.",
          { code: "forbidden_person_scope" },
        ),
      }
    : { ok: true as const, personId };
}

export const selfOnly = (c: OrgContext) => {
  const r = resolvePersonId(c, c.req.param("personId") ?? "", {
    selfOnly: true,
  });
  return r.ok ? null : r.response;
};

export const selfOnlyMw: MiddlewareHandler<
  OrgEnv,
  string,
  BlankInput,
  ReturnType<typeof problem<403>>
> = async (c, next) => selfOnly(c) ?? (await next());

export const toPersonRole = (
  roles: readonly string[] | string,
): "admin" | "member" =>
  (typeof roles === "string" ? roles === "admin" : roles.includes("admin"))
    ? "admin"
    : "member";

export async function readJsonBody(c: Context): Promise<unknown> {
  const text = await c.req.text().catch(() => "");
  if (!text.trim()) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export async function readJsonObject(
  c: Context,
): Promise<Record<string, unknown> | null> {
  const parsed = await readJsonBody(c);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : null;
}

export function pickFields(
  body: Record<string, unknown> | null,
  keys: readonly string[],
  rename: Record<string, string> = {},
) {
  const out: Record<string, unknown> = {};
  if (body)
    for (const k of keys)
      if (body[k] !== undefined) out[rename[k] ?? k] = body[k];
  return out;
}

export const EPOCH_ISO = new Date(0).toISOString();
export const seg = encodeURIComponent;

export function toIsoString(value: unknown): string | null {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export type ServiceResultLike<T = unknown> =
  | { readonly ok: true; readonly data: T; readonly status?: 200 | 201 | 204 }
  | {
      readonly ok: false;
      readonly status: ProblemStatusCode;
      readonly detail?: string;
      readonly error?: string;
      readonly code?: string;
      readonly extra?: Record<string, unknown>;
      readonly retryAfter?: string;
    };

export function replyOutcome<T>(
  c: OrgContext,
  res: ServiceResultLike<T>,
  map?: (data: T) => unknown,
  okStatus?: 200 | 201 | 204,
) {
  if (!res.ok) {
    if (res.retryAfter) c.header("Retry-After", res.retryAfter);
    return problem(
      c,
      res.status,
      res.detail ?? res.error ?? "Request failed.",
      {
        ...(res.code ? { code: res.code } : {}),
        ...(res.extra ? { extra: res.extra } : {}),
      },
    );
  }
  const status = okStatus ?? res.status ?? 200;
  return status === 204
    ? c.body(null, 204)
    : c.json(map ? map(res.data) : res.data, status);
}

export async function forwardJson(
  c: OrgContext,
  res: Response,
  map?: (body: Record<string, unknown>) => unknown,
) {
  if (!res.ok) return toProblemResponse(c, res);
  if (res.status === 204) return c.body(null, 204);
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return c.json(map ? map(body) : body, res.status === 201 ? 201 : 200);
}

export const unavail = (
  c: OrgContext,
  detail: string,
  code = "not_available",
) => notAvailable(c, detail, code, 503);
export const goneHandler = (detail: string, code: string) => (c: OrgContext) =>
  problem(c, 410, detail, { code });
export const isNamedError = (err: unknown, name: string): err is Error =>
  err instanceof Error && err.name === name;
export const namedErrorStatus = (
  err: unknown,
  name: string,
): ProblemStatusCode | null => {
  if (!isNamedError(err, name) || !("status" in err)) return null;
  const s = (err as { status: unknown }).status;
  return typeof s === "number" ? (s as ProblemStatusCode) : null;
};

export function svcRunner<S>(
  svc: S | undefined,
  unavailDetail: string,
  mapErr: (c: OrgContext, error: unknown) => ReturnType<typeof problem>,
  unavailCode?: string,
  unavailStatus: 501 | 503 = 501,
) {
  return async <R>(c: OrgContext, fn: (s: S) => Promise<R>) => {
    if (!svc) return notAvailable(c, unavailDetail, unavailCode, unavailStatus);
    try {
      return await fn(svc);
    } catch (error) {
      return mapErr(c, error);
    }
  };
}
