import { Hono } from "hono";
import { loadConfig } from "../config";
import type { TransportDeps } from "./deps";
import { buildOpenApiDocument, type OpenApiDocument } from "./openapi";
import { collectV2OpenApiMounts } from "./v2-router";

function createOpenApiIntrospectionConfig() {
  return loadConfig({
    NODE_ENV: "development",
    SUPABOTS_SINGLE_USER: "true",
    DATABASE_URL: "postgres://introspect:introspect@127.0.0.1:5432/introspect",
    KEY_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
    SESSION_SECRET: "openapi-introspection-session-secret-placeholder-32b",
    AGENT_RUNTIME_URL: "http://127.0.0.1:4111",
  });
}

/**
 * Builds the canonical OpenAPI 3.1.0 document directly from the live chained Hono routers.
 */
export function buildDerivedOpenApiDocument(options?: {
  version?: string;
}): OpenApiDocument {
  const dummyDeps: TransportDeps = {
    config: createOpenApiIntrospectionConfig(),
    requireUser: async (_c, next) => next(),
  };
  return buildOpenApiDocument(collectV2OpenApiMounts(dummyDeps), {
    title: "SupaBots API",
    version: options?.version ?? "1.1.0",
  });
}

let cachedDocument: OpenApiDocument | null = null;

/**
 * Serves `GET /api/openapi.json` (derived natively from Hono routes + Zod 4 schemas).
 */
export function createOpenApiRoutes(version?: string) {
  return new Hono().get("/", (c) => {
    cachedDocument ??= buildDerivedOpenApiDocument({ version });
    c.header("cache-control", "private, max-age=300");
    return c.json(cachedDocument, 200);
  });
}

export type OpenApiRoutes = ReturnType<typeof createOpenApiRoutes>;
