import { CHAT_CSRF_HEADER, CHAT_CSRF_VALUE } from "@/lib/chat/types";
import { client, tryClient } from "@/lib/client";
import type {
  BackgroundAgent,
  BackgroundAgentBotGrant,
  BackgroundAgentSession,
  BackgroundAgentSessionsResponse,
  BackgroundAgentsListResponse,
  CreateBackgroundAgentInput,
  DetectedLocalAgent,
  DriverProbeResult,
  ProbeDraftInput,
  RegistryImportResponse,
  RegistryListResponse,
  SessionActionInput,
  UpdateBackgroundAgentInput,
} from "./types";

const BASE = "/api/background-agents";
const HEADERS = { [CHAT_CSRF_HEADER]: CHAT_CSRF_VALUE };
const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const enc = encodeURIComponent;
const str = (o: Record<string, unknown>, k: string) =>
  typeof o[k] === "string" ? o[k] : undefined;

async function readErr(res: Response, fallback: string): Promise<string> {
  const b = (await res.json().catch(() => null)) as { error?: unknown } | null;
  return typeof b?.error === "string" ? b.error : fallback;
}

async function tryJson(
  url: string,
  fallback: string,
  init?: Parameters<typeof tryClient>[1],
): Promise<{ missing: true } | { missing: false; data: unknown }> {
  const res = await tryClient(url, init);
  if (res.status === 404) return { missing: true };
  if (!res.ok) throw new Error(await readErr(res, fallback));
  return { missing: false, data: await res.json().catch(() => null) };
}

async function tryArr<T>(
  url: string,
  key: string,
  fallback: string,
  signal?: AbortSignal,
): Promise<T[]> {
  const res = await tryJson(url, fallback, { signal });
  return !res.missing && isObj(res.data) && Array.isArray(res.data[key])
    ? (res.data[key] as T[])
    : [];
}

const isProbe = (v: unknown): v is DriverProbeResult =>
  isObj(v) && typeof v.ok === "boolean";

const unwrapProbe = (raw: unknown): DriverProbeResult =>
  isObj(raw) && isProbe(raw.probe)
    ? raw.probe
    : isProbe(raw)
      ? raw
      : { ok: false, status: "error", error: "Unexpected probe response." };

const mutate = (
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  fallback: string,
  body?: unknown,
) =>
  client(path, {
    method,
    headers: HEADERS,
    ...(body !== undefined ? { body } : {}),
    fallback,
  });

const mutateJson = async <T>(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  fallback: string,
  body?: unknown,
  defaultVal?: T,
): Promise<T> => {
  const res = await mutate(method, path, fallback, body);
  return (
    defaultVal === undefined ? res.json() : res.json().catch(() => defaultVal)
  ) as Promise<T>;
};

export async function listBackgroundAgents(
  options: {
    includeCatalog?: boolean;
    includeDetected?: boolean;
    signal?: AbortSignal;
  } = {},
): Promise<BackgroundAgentsListResponse> {
  const inc = [
    options.includeCatalog && "catalog",
    options.includeDetected && "detected",
  ].filter(Boolean);
  const res = await tryJson(
    `${BASE}${inc.length ? `?include=${inc.join(",")}` : ""}`,
    "Couldn't load your Background Agents.",
    { signal: options.signal },
  );
  if (res.missing || !isObj(res.data))
    return { agents: [], catalog: [], detected: [] };
  const raw = res.data;
  return {
    agents: Array.isArray(raw.agents) ? (raw.agents as BackgroundAgent[]) : [],
    catalog: Array.isArray(raw.catalog)
      ? (raw.catalog as BackgroundAgentsListResponse["catalog"])
      : undefined,
    detected: Array.isArray(raw.detected)
      ? (raw.detected as DetectedLocalAgent[])
      : undefined,
  };
}

export async function createBackgroundAgent(
  input: CreateBackgroundAgentInput,
): Promise<{ agent: BackgroundAgent; callbackToken?: string | null }> {
  const data = await mutateJson<
    { agent: BackgroundAgent; callbackToken?: string | null } | BackgroundAgent
  >("POST", BASE, "Couldn't connect that Background Agent.", input);
  return "agent" in data
    ? { agent: data.agent, callbackToken: data.callbackToken }
    : { agent: data };
}

export const updateBackgroundAgent = (
  id: string,
  input: UpdateBackgroundAgentInput,
): Promise<BackgroundAgent> =>
  client<BackgroundAgent>(`${BASE}/${enc(id)}`, "agent", {
    method: "PATCH",
    headers: HEADERS,
    body: input,
    fallback: "Couldn't update that Background Agent.",
  });

export async function deleteBackgroundAgent(
  id: string,
): Promise<{ deleted: boolean; id: string }> {
  const body = await mutateJson<{ deleted?: boolean; id?: string } | null>(
    "DELETE",
    `${BASE}/${enc(id)}`,
    "Couldn't disconnect that Background Agent.",
    undefined,
    null,
  );
  return { deleted: body?.deleted ?? true, id: body?.id ?? id };
}

export async function probeBackgroundAgent(
  id: string,
): Promise<DriverProbeResult> {
  const e = enc(id);
  const first = await tryClient(`${BASE}/${e}/probe`, {
    method: "POST",
    headers: HEADERS,
  });
  const res =
    first.status === 404
      ? await mutate(
          "POST",
          `${BASE}/${e}/test`,
          "Couldn't test that Background Agent.",
        )
      : first;
  if (!res.ok)
    throw new Error(await readErr(res, "Couldn't test that Background Agent."));
  return unwrapProbe(await res.json().catch(() => null));
}

export const probeDraftBackgroundAgent = async (
  input: ProbeDraftInput,
): Promise<DriverProbeResult> =>
  unwrapProbe(
    await mutateJson(
      "POST",
      `${BASE}/probe`,
      "Couldn't reach that Background Agent.",
      input,
      null,
    ),
  );

export const listAgentGrants = (id: string, signal?: AbortSignal) =>
  tryArr<BackgroundAgentBotGrant>(
    `${BASE}/${enc(id)}/grants`,
    "grants",
    "Couldn't load Bot grants for that Background Agent.",
    signal,
  );

export const grantBotBackgroundAgent = (
  backgroundAgentId: string,
  botId: string,
  options?: { policy?: "auto" | "ask" },
): Promise<{ granted: boolean; grant?: BackgroundAgentBotGrant }> =>
  mutateJson(
    "PUT",
    `${BASE}/${enc(backgroundAgentId)}/grants/${enc(botId)}`,
    "Couldn't grant that Bot access.",
    options,
    { granted: true },
  );

export const revokeBotBackgroundAgent = (
  backgroundAgentId: string,
  botId: string,
): Promise<{ revoked: boolean }> =>
  mutateJson(
    "DELETE",
    `${BASE}/${enc(backgroundAgentId)}/grants/${enc(botId)}`,
    "Couldn't revoke that Bot's access.",
    undefined,
    { revoked: true },
  );

export const listBotBackgroundAgents = (botId: string, signal?: AbortSignal) =>
  tryArr<BackgroundAgent>(
    `/api/bots/${enc(botId)}/background-agents`,
    "agents",
    "Couldn't load Background Agents for this Bot.",
    signal,
  );

export interface RotateBackgroundAgentTokenResult {
  token?: string;
  callbackToken?: string;
  webhookSecret?: string;
  issuedAt?: string;
  revoked?: boolean;
}

export async function rotateBackgroundAgentToken(
  id: string,
  input: {
    action: "rotate" | "revoke";
    target: "callback_token" | "webhook_secret";
  },
): Promise<RotateBackgroundAgentTokenResult> {
  const raw = await mutateJson<unknown>(
    "POST",
    `${BASE}/${enc(id)}/token`,
    "Couldn't update that Background Agent token.",
    input,
    null,
  );
  if (!isObj(raw)) return {};
  const callbackToken = str(raw, "callbackToken");
  const webhookSecret = str(raw, "webhookSecret");
  const token = str(raw, "token") ?? callbackToken ?? webhookSecret;
  const issuedAt = str(raw, "issuedAt");
  const revoked = typeof raw.revoked === "boolean" ? raw.revoked : undefined;
  const out: RotateBackgroundAgentTokenResult = {};
  if (token !== undefined) out.token = token;
  if (callbackToken !== undefined) out.callbackToken = callbackToken;
  if (webhookSecret !== undefined) out.webhookSecret = webhookSecret;
  if (issuedAt !== undefined) out.issuedAt = issuedAt;
  if (revoked !== undefined) out.revoked = revoked;
  return out;
}

export async function listBackgroundAgentRegistry(
  signal?: AbortSignal,
): Promise<RegistryListResponse> {
  const res = await tryJson(
    `${BASE}/registry`,
    "Couldn't load the Background Agent registry.",
    { signal },
  );
  if (res.missing || !isObj(res.data) || !Array.isArray(res.data.manifests))
    return { schemaVersion: 1, count: 0, manifests: [] };
  return {
    schemaVersion: 1,
    count:
      typeof res.data.count === "number"
        ? res.data.count
        : res.data.manifests.length,
    manifests: res.data.manifests as RegistryListResponse["manifests"],
  };
}

export const importBackgroundAgentRegistry = (input: {
  url?: string;
  agentId?: string;
  manifest?: unknown;
}): Promise<RegistryImportResponse> =>
  mutateJson(
    "POST",
    `${BASE}/registry/import`,
    "Couldn't import that manifest.",
    input,
  );

type DetectedLocalResponse = {
  detected: DetectedLocalAgent[];
  scope?: "local_host" | "desktop_only";
  cached?: boolean;
  scannedAt?: string | null;
};

async function fetchDetectedLocal(
  method: "GET" | "POST",
  fallback: string,
  signal?: AbortSignal,
): Promise<DetectedLocalResponse> {
  const res = await tryJson(`${BASE}/detect-local`, fallback, {
    method,
    ...(method === "POST" ? { headers: HEADERS } : {}),
    signal,
  });
  if (res.missing || !isObj(res.data)) return { detected: [] };
  const raw = res.data;
  const list = Array.isArray(raw.detected)
    ? raw.detected
    : Array.isArray(raw.binaries)
      ? raw.binaries
      : [];
  const out: DetectedLocalResponse = { detected: list as DetectedLocalAgent[] };
  if (raw.scope === "local_host" || raw.scope === "desktop_only")
    out.scope = raw.scope;
  if (typeof raw.cached === "boolean") out.cached = raw.cached;
  if (typeof raw.scannedAt === "string" || raw.scannedAt === null)
    out.scannedAt = raw.scannedAt;
  return out;
}

export const getDetectedLocalBackgroundAgents = (signal?: AbortSignal) =>
  fetchDetectedLocal(
    "GET",
    "Couldn't load local Background Agent binaries.",
    signal,
  );

export const detectLocalBackgroundAgents = (signal?: AbortSignal) =>
  fetchDetectedLocal(
    "POST",
    "Couldn't scan local Background Agent binaries.",
    signal,
  );

function normalizeSession(raw: BackgroundAgentSession): BackgroundAgentSession {
  if (!isObj(raw)) return raw;
  const rec: Record<string, unknown> = { ...raw };
  const botId = str(rec, "botId") ?? "";
  return {
    ...raw,
    backgroundAgentName:
      str(rec, "backgroundAgentName") ||
      str(rec, "agentName") ||
      "Background Agent",
    botName: str(rec, "botName") || botId,
    startedAt:
      str(rec, "startedAt") ||
      str(rec, "createdAt") ||
      new Date().toISOString(),
  };
}

export async function listBackgroundAgentSessions(
  options: {
    botId?: string;
    backgroundAgentId?: string;
    status?: string;
    limit?: number;
    signal?: AbortSignal;
  } = {},
): Promise<BackgroundAgentSessionsResponse> {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(options))
    if (k !== "signal" && v !== undefined && v !== "") params.set(k, String(v));
  const qs = params.toString();
  const res = await tryJson(
    `${BASE}/sessions${qs ? `?${qs}` : ""}`,
    "Couldn't load Background Agent runs.",
    { signal: options.signal },
  );
  if (res.missing || !isObj(res.data))
    return {
      sessions: [],
      counts: { needsDecision: 0, running: 0, completed: 0, total: 0 },
    };
  return {
    sessions: Array.isArray(res.data.sessions)
      ? (res.data.sessions as BackgroundAgentSession[]).map(normalizeSession)
      : [],
    counts: isObj(res.data.counts)
      ? (res.data.counts as BackgroundAgentSessionsResponse["counts"])
      : undefined,
  };
}

export async function sendBackgroundAgentSessionAction(
  sessionId: string,
  input: SessionActionInput,
): Promise<{ ok: boolean; session?: BackgroundAgentSession }> {
  const raw = await mutateJson<{
    ok?: boolean;
    session?: BackgroundAgentSession;
  } | null>(
    "POST",
    `${BASE}/sessions/${enc(sessionId)}/action`,
    "Couldn't apply that action to the background run.",
    input,
    null,
  );
  return { ok: raw?.ok ?? true, session: raw?.session };
}

export const backgroundAgentsStreamUrl = (): string => `${BASE}/stream`;

export function mcpCallbackUrl(agentId: string): string {
  const origin =
    typeof window !== "undefined" &&
    window.location?.origin &&
    window.location.origin !== "null"
      ? window.location.origin
      : "https://supabots.example.com";
  return `${origin}${BASE}/mcp/connections/${enc(agentId)}`;
}
