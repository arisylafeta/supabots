#!/usr/bin/env bun
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { OpenApiDocument } from "../server/src/transport/openapi";
import { buildDerivedOpenApiDocument } from "../server/src/transport/openapi-registry";

interface OpenApiBaselineSnapshot {
  readonly schemaVersion: number;
  readonly operations: ReadonlyArray<{
    readonly method: string;
    readonly path: string;
    readonly operationId: string;
    readonly parameters: ReadonlyArray<{
      readonly name: string;
      readonly in: string;
      readonly required: boolean;
    }>;
  }>;
  readonly desktopRelayPaths?: readonly string[];
}

function diffOpenApiBaseline(
  derived: OpenApiDocument,
  baseline: OpenApiBaselineSnapshot,
) {
  const breaking: string[] = [];
  const seen = new Set<string>();
  for (const baseOp of baseline.operations) {
    const key = `${baseOp.method.toUpperCase()} ${baseOp.path}`;
    seen.add(key);
    const derivedOp = derived.paths[baseOp.path]?.[baseOp.method.toLowerCase()];
    if (!derivedOp) {
      breaking.push(
        `Removed external operation: ${key} (${baseOp.operationId})`,
      );
      continue;
    }
    const derivedParams = new Map(
      (derivedOp.parameters ?? []).map((p) => [`${p.in}:${p.name}`, p]),
    );
    for (const bp of baseOp.parameters) {
      const dp = derivedParams.get(`${bp.in}:${bp.name}`);
      if (bp.in === "path" && !dp)
        breaking.push(`Missing path parameter "${bp.name}" on ${key}`);
      else if (!bp.required && dp?.required)
        breaking.push(`Parameter "${bp.name}" became required on ${key}`);
    }
  }
  const added = Object.entries(derived.paths).flatMap(([p, item]) =>
    Object.keys(item)
      .map((m) => `${m.toUpperCase()} ${p}`)
      .filter((k) => !seen.has(k)),
  );
  return {
    ok: breaking.length === 0,
    checked: baseline.operations.length,
    breaking,
    added,
  };
}

const ROOT = resolve(import.meta.dir, "..");
const OUTPUT_PATH = resolve(ROOT, "server/dist/openapi.json");
const BASELINE_PATH = resolve(
  ROOT,
  "server/src/transport/openapi-baseline.json",
);

const args = new Set(process.argv.slice(2));
const doWrite =
  args.has("--write") || (!args.has("--diff") && !args.has("--stdout"));
const doDiff = args.has("--diff");
const doStdout = args.has("--stdout");

const derived = buildDerivedOpenApiDocument();
const pathCount = Object.keys(derived.paths).length;
const opCount = Object.values(derived.paths).reduce(
  (sum, item) => sum + Object.keys(item).length,
  0,
);

if (doWrite) {
  await mkdir(dirname(OUTPUT_PATH), { recursive: true });
  await writeFile(OUTPUT_PATH, `${JSON.stringify(derived, null, 2)}\n`, "utf8");
  console.log(
    `Wrote derived OpenAPI ${derived.openapi} (${opCount} operations across ${pathCount} paths) -> ${OUTPUT_PATH}`,
  );
}

if (doStdout) {
  process.stdout.write(`${JSON.stringify(derived, null, 2)}\n`);
}

if (doDiff) {
  const baseline = JSON.parse(
    await readFile(BASELINE_PATH, "utf8"),
  ) as OpenApiBaselineSnapshot;
  const diff = diffOpenApiBaseline(derived, baseline);
  const missingRelay: string[] = [];
  for (const relayEntry of baseline.desktopRelayPaths ?? []) {
    const [rawMethod, rawPath] = relayEntry.includes(" ")
      ? (relayEntry.split(/\s+/, 2) as [string, string])
      : ["GET", relayEntry];
    const normalized = rawPath.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
    if (!normalized.startsWith("/api/v2/")) continue;
    if (!derived.paths[normalized]?.[rawMethod.toLowerCase()]) {
      missingRelay.push(`${rawMethod.toUpperCase()} ${normalized}`);
    }
  }
  if (!diff.ok || missingRelay.length > 0) {
    console.error(
      `OpenAPI diff FAILED (checked ${diff.checked} baseline ops, ${diff.breaking.length} breaking, ${missingRelay.length} missing desktop relay paths):`,
    );
    for (const issue of diff.breaking) console.error(`  - ${issue}`);
    for (const relay of missingRelay) {
      console.error(`  - Missing desktop relay path: ${relay}`);
    }
    process.exit(1);
  }
  console.log(
    `OpenAPI diff PASSED: ${diff.checked}/${diff.checked} baseline operations matched, 0 breaking changes, ${diff.added.length} added, ${(baseline.desktopRelayPaths ?? []).length} desktop relay paths verified.`,
  );
}
