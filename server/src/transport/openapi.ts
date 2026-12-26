import type { BlankInput, Env, MiddlewareHandler } from "hono/types";
import { z } from "zod";

/** Native OpenAPI 3.1.0 generator derived from chained Hono routes + Zod 4 `z.toJSONSchema()`. */
export const ROUTE_OPENAPI_META = Symbol.for("supabots:openapi:route");

export type RouteInput<
  Q extends z.ZodType | undefined,
  Req extends z.ZodType | undefined,
> = [Q] extends [z.ZodType]
  ? [Req] extends [z.ZodType]
    ? {
        in: { query: z.input<Q>; json: z.input<Req> };
        out: { query: z.output<Q>; json: z.output<Req> };
      }
    : { in: { query: z.input<Q> }; out: { query: z.output<Q> } }
  : [Req] extends [z.ZodType]
    ? { in: { json: z.input<Req> }; out: { json: z.output<Req> } }
    : BlankInput;

export interface RouteOpenApiMeta<
  Q extends z.ZodType | undefined = z.ZodType | undefined,
  Req extends z.ZodType | undefined = z.ZodType | undefined,
> {
  readonly operationId: string;
  readonly summary: string;
  readonly tag: string;
  readonly publicApi?: boolean;
  readonly requiresAuth?: boolean;
  readonly querySchema?: Q;
  readonly requestBodySchema?: Req;
  readonly responseStatus?: number;
  readonly responseSchema?: z.ZodType;
  readonly responseContentType?: string;
  readonly deprecated?: boolean;
  readonly sunset?: string;
}

export function describeRoute<
  E extends Env = Env,
  Q extends z.ZodType | undefined = undefined,
  Req extends z.ZodType | undefined = undefined,
>(
  meta: RouteOpenApiMeta<Q, Req>,
): MiddlewareHandler<E, string, RouteInput<Q, Req>, never> {
  const mw: MiddlewareHandler<E, string, RouteInput<Q, Req>, never> & {
    [ROUTE_OPENAPI_META]?: RouteOpenApiMeta;
  } = async (_c, next) => {
    await next();
  };
  mw[ROUTE_OPENAPI_META] = meta;
  return mw;
}

export interface InspectableRouter {
  readonly routes: ReadonlyArray<{
    readonly method: string;
    readonly path: string;
    readonly handler: unknown;
  }>;
}
export interface OpenApiRouterMount {
  readonly prefix: string;
  readonly router: InspectableRouter;
}
export interface OpenApiParameter {
  readonly name: string;
  readonly in: "path" | "query";
  readonly required: boolean;
  readonly schema: Record<string, unknown>;
}
export interface OpenApiOperation {
  readonly operationId: string;
  readonly summary: string;
  readonly tags: readonly string[];
  readonly parameters?: readonly OpenApiParameter[];
  readonly requestBody?: {
    readonly required: boolean;
    readonly content: Record<
      string,
      { readonly schema: Record<string, unknown> }
    >;
  };
  readonly responses: Record<string, unknown>;
  readonly security: ReadonlyArray<Record<string, readonly string[]>>;
  readonly deprecated?: boolean;
  readonly "x-sunset"?: string;
}
export interface OpenApiDocument {
  readonly openapi: "3.1.0";
  readonly info: { readonly title: string; readonly version: string };
  readonly security: ReadonlyArray<Record<string, readonly string[]>>;
  readonly components: { readonly securitySchemes: Record<string, unknown> };
  readonly paths: Record<string, Record<string, OpenApiOperation>>;
}

const HTTP_METHODS = new Set(["get", "post", "put", "patch", "delete"]);
const DEFAULT_SEC = [{ webSession: [] }, { bearerAuth: [] }] as const;
const PROBLEM_JSON_SCHEMA = {
  type: "object",
  required: ["type", "title", "status", "detail"],
  properties: {
    type: { type: "string" },
    title: { type: "string" },
    status: { type: "integer" },
    detail: { type: "string" },
    code: { type: "string" },
  },
};

function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _, ...rest } = z.toJSONSchema(schema, {
    unrepresentable: "any",
  }) as Record<string, unknown>;
  return rest;
}

function normalizePath(prefix: string, routePath: string): string {
  const p = prefix.replace(/\/+$/, "");
  const r = routePath === "/" ? "" : routePath.replace(/\/+$/, "");
  const s = !r || r.startsWith("/") ? r : `/${r}`;
  return `${p}${s}`.replace(/:([A-Za-z0-9_]+)(?:\{[^}]+\})?/g, "{$1}") || "/";
}

function extractParams(
  openApiPath: string,
  querySchema?: z.ZodType,
): OpenApiParameter[] {
  const params: OpenApiParameter[] = [];
  for (const [, name] of openApiPath.matchAll(/\{([A-Za-z0-9_]+)\}/g)) {
    if (name)
      params.push({
        name,
        in: "path",
        required: true,
        schema: { type: "string" },
      });
  }
  if (!querySchema) return params;
  const json = toJsonSchema(querySchema);
  const props = json.properties as
    | Record<string, Record<string, unknown>>
    | undefined;
  if (!props || typeof props !== "object") return params;
  const req = new Set(
    Array.isArray(json.required)
      ? json.required.filter((x): x is string => typeof x === "string")
      : [],
  );
  for (const [name, schema] of Object.entries(props).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    params.push({ name, in: "query", required: req.has(name), schema });
  }
  return params;
}

export function buildOpenApiDocument(
  mounts: readonly OpenApiRouterMount[],
  options: { title?: string; version?: string } = {},
): OpenApiDocument {
  const paths: Record<string, Record<string, OpenApiOperation>> = {};
  for (const mount of mounts) {
    for (const route of mount.router.routes) {
      const method = route.method.toLowerCase();
      if (!HTTP_METHODS.has(method)) continue;
      const meta = (
        route.handler as {
          readonly [ROUTE_OPENAPI_META]?: RouteOpenApiMeta;
        } | null
      )?.[ROUTE_OPENAPI_META];
      if (!meta || meta.publicApi === false) continue;

      const fullPath = normalizePath(mount.prefix, route.path);
      const parameters = extractParams(fullPath, meta.querySchema);
      const statusKey = String(meta.responseStatus ?? 200);
      const ct = meta.responseContentType ?? "application/json";
      const okRes =
        statusKey === "204"
          ? { description: "No Content" }
          : {
              description: "Success",
              content: {
                [ct]: {
                  schema: meta.responseSchema
                    ? toJsonSchema(meta.responseSchema)
                    : { type: "object" },
                },
              },
            };

      const op: OpenApiOperation = {
        operationId: meta.operationId,
        summary: meta.summary,
        tags: [meta.tag],
        ...(parameters.length > 0 ? { parameters } : {}),
        ...(meta.requestBodySchema
          ? {
              requestBody: {
                required: true,
                content: {
                  "application/json": {
                    schema: toJsonSchema(meta.requestBodySchema),
                  },
                },
              },
            }
          : {}),
        responses: {
          [statusKey]: okRes,
          default: {
            description: "RFC-9457 Problem Details",
            content: {
              "application/problem+json": { schema: PROBLEM_JSON_SCHEMA },
            },
          },
        },
        security: meta.requiresAuth === false ? [] : DEFAULT_SEC,
        ...(meta.deprecated ? { deprecated: true } : {}),
        ...(meta.sunset ? { "x-sunset": meta.sunset } : {}),
      };
      const pathItem = paths[fullPath] ?? {};
      paths[fullPath] = pathItem;
      pathItem[method] = op;
    }
  }
  return {
    openapi: "3.1.0",
    info: {
      title: options.title ?? "SupaBots API",
      version: options.version ?? "1.1.0",
    },
    security: DEFAULT_SEC,
    components: {
      securitySchemes: {
        webSession: {
          type: "apiKey",
          in: "cookie",
          name: "better-auth.session_token",
        },
        bearerAuth: { type: "http", scheme: "bearer" },
      },
    },
    paths: Object.fromEntries(
      Object.entries(paths).sort(([a], [b]) => a.localeCompare(b)),
    ),
  };
}
