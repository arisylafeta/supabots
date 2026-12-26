import type { Context, MiddlewareHandler } from "hono";
import { createFactory } from "hono/factory";
import type {
  ClientErrorStatusCode,
  ContentfulStatusCode,
  ServerErrorStatusCode,
} from "hono/utils/http-status";
import type { AppVariables } from "../auth/types";
import { describeRoute, type RouteOpenApiMeta } from "./openapi";

/** Layer 3 Organization-Scoped Transport Helpers — ZERO `db/` or `drizzle-orm` imports. */
export const DEFAULT_ORGANIZATION_ID = "default";
export type OrgVariables = AppVariables & { organizationId?: string };
export interface OrgEnv {
  Variables: OrgVariables;
}
export type ProblemStatusCode = ClientErrorStatusCode | ServerErrorStatusCode;
export type OrgContext = Context<OrgEnv>;
export const orgFactory = createFactory<OrgEnv>();

const humanizeOp = (id: string) => {
  const s = id.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export const tagOp =
  (tag: string) =>
  (
    operationId: string,
    extra?:
      | number
      | (Omit<RouteOpenApiMeta, "operationId" | "summary" | "tag"> & {
          summary?: string;
        }),
  ) =>
    describeRoute<OrgEnv>({
      operationId,
      summary:
        (typeof extra === "object" && extra.summary) || humanizeOp(operationId),
      tag,
      ...(typeof extra === "number" ? { responseStatus: extra } : extra),
    });

const STATUS_TITLES: Record<number, string> = {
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

export interface ProblemOptions {
  readonly type?: string;
  readonly title?: string;
  readonly code?: string;
  readonly extra?: Record<string, unknown>;
}
export interface ProblemDetails {
  readonly type: string;
  readonly title: string;
  readonly status: number;
  readonly detail: string;
  readonly code?: string;
  readonly [key: string]: unknown;
}

export function problem<S extends ContentfulStatusCode>(
  context: Context,
  status: S,
  detail: string,
  options: ProblemOptions | string = {},
) {
  const opt = typeof options === "string" ? { code: options } : options;
  const payload: ProblemDetails = {
    type: opt.type ?? "about:blank",
    title: opt.title ?? STATUS_TITLES[status] ?? "Error",
    status,
    detail,
    ...(opt.code ? { code: opt.code } : {}),
    ...(opt.extra ?? {}),
  };
  return context.json(payload, status, {
    "content-type": "application/problem+json; charset=utf-8",
  });
}

export function requireOrgAdmin(
  context: OrgContext,
  detail = "Only an admin can do this.",
) {
  return context.var.actor.role === "admin"
    ? null
    : problem(context, 403, detail, { code: "admin_only" });
}

export const adminOnly =
  (detail?: string): MiddlewareHandler<OrgEnv> =>
  async (c, next) =>
    requireOrgAdmin(c, detail) ?? (await next());

export function notAvailable<S extends ContentfulStatusCode = 501>(
  context: Context,
  detail: string,
  code = "not_available",
  status: S = 501 as S,
) {
  return problem(context, status, detail, { code });
}

export async function toProblemResponse(context: Context, response: Response) {
  const status = (
    response.status >= 400 && response.status <= 599 ? response.status : 500
  ) as ProblemStatusCode;
  const parsed: unknown = await response
    .clone()
    .json()
    .catch(() => null);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const r = parsed as Record<string, unknown>;
    const detail =
      typeof r.detail === "string"
        ? r.detail
        : typeof r.error === "string"
          ? r.error
          : (STATUS_TITLES[status] ?? "Request failed.");
    const {
      error: _e,
      detail: _d,
      type: rawType,
      title: rawTitle,
      status: _s,
      code: rawCode,
      ...rest
    } = r;
    return problem(context, status, detail, {
      type: typeof rawType === "string" ? rawType : "about:blank",
      title: typeof rawTitle === "string" ? rawTitle : undefined,
      code: typeof rawCode === "string" ? rawCode : undefined,
      extra: rest,
    });
  }
  const text = await response.text().catch(() => "");
  return problem(
    context,
    status,
    text.trim() || STATUS_TITLES[status] || "Request failed.",
  );
}

export function createOrgRequireUser(
  requireUser: MiddlewareHandler<{ Variables: AppVariables }>,
): MiddlewareHandler<OrgEnv> {
  return async (context, next) => {
    const appCtx: Context<{ Variables: AppVariables }> = context;
    const result = await requireUser(appCtx, next);
    if (result instanceof Response && result.status >= 400) {
      return toProblemResponse(context, result);
    }
    if (context.res && context.res.status >= 400) {
      const ct = context.res.headers.get("content-type") ?? "";
      if (!ct.includes("application/problem+json")) {
        context.res = await toProblemResponse(context, context.res);
      }
    }
    return result;
  };
}

export const resolveOrganization: MiddlewareHandler<OrgEnv> = async (
  c,
  next,
) => {
  if (c.req.param("organizationId") !== DEFAULT_ORGANIZATION_ID) {
    return problem(c, 404, "Organization not found.", {
      code: "organization_not_found",
    });
  }
  c.set("organizationId", DEFAULT_ORGANIZATION_ID);
  return next();
};

export function resolvePersonId(
  context: OrgContext,
  rawPersonId: string,
  options: { selfOnly?: boolean } = {},
) {
  const actor = context.var.actor;
  const personId = rawPersonId === "me" ? actor.id : rawPersonId;
  if (options.selfOnly && personId !== actor.id) {
    return {
      ok: false as const,
      response: problem(
        context,
        403,
        "You can only access your own settings and personal resources.",
        { code: "forbidden_person_scope" },
      ),
    };
  }
  return { ok: true as const, personId };
}

export const selfOnly = (c: OrgContext) => {
  const r = resolvePersonId(c, c.req.param("personId") ?? "", {
    selfOnly: true,
  });
  return r.ok ? null : r.response;
};

export const selfOnlyMw: MiddlewareHandler<OrgEnv> = async (c, next) =>
  selfOnly(c) ?? (await next());

export function toPersonRole(
  roles: readonly string[] | string,
): "admin" | "member" {
  return (
    typeof roles === "string"
      ? roles === "admin"
      : roles.includes("admin")
  )
    ? "admin"
    : "member";
}

export async function readJsonBody(context: Context): Promise<unknown> {
  const text = await context.req.text().catch(() => "");
  if (!text.trim()) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export async function readJsonObject(
  context: Context,
): Promise<Record<string, unknown> | null> {
  const parsed = await readJsonBody(context);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : null;
}

export const EPOCH_ISO = new Date(0).toISOString();

export function toIsoString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export const seg = (value: string): string => encodeURIComponent(value);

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
  return c.json(
    map ? map(body) : body,
    (res.status === 201 ? 201 : 200) as 200 | 201,
  );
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
