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
const MUTATION_HEADERS: Record<string, string> = {
  [CHAT_CSRF_HEADER]: CHAT_CSRF_VALUE,
};
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const enc = encodeURIComponent;

async function readError(
  response: Response,
  fallback: string,
): Promise<string> {
  const body = (await response.json().catch(() => null)) as {
    error?: unknown;
  } | null;
  return typeof body?.error === "string" ? body.error : fallback;
}

async function tryJson(
  url: string,
  fallback: string,
  init?: Parameters<typeof tryClient>[1],
): Promise<{ missing: true } | { missing: false; data: unknown }> {
  const response = await tryClient(url, init);
  if (response.status === 404) return { missing: true };
  if (!response.ok) throw new Error(await readError(response, fallback));
  return { missing: false, data: await response.json().catch(() => null) };
}

function isProbeResult(v: unknown): v is DriverProbeResult {
  return isObject(v) && typeof v.ok === "boolean";
}

function unwrapProbe(raw: unknown): DriverProbeResult {
  if (isObject(raw) && isProbeResult(raw.probe)) return raw.probe;
  if (isProbeResult(raw)) return raw;
  return { ok: false, status: "error", error: "Unexpected probe response." };
}

export async function listBackgroundAgents(
  options: {
    includeCatalog?: boolean;
    includeDetected?: boolean;
    signal?: AbortSignal;
  } = {},
): Promise<BackgroundAgentsListResponse> {
  const includes = [
    ...(options.includeCatalog ? ["catalog"] : []),
    ...(options.includeDetected ? ["detected"] : []),
  ];
  const res = await tryJson(
    `${BASE}${includes.length ? `?include=${includes.join(",")}` : ""}`,
    "Couldn't load your Background Agents.",
    { signal: options.signal },
  );
  if (res.missing || !isObject(res.data))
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

const mutate = (
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  fallback: string,
  body?: unknown,
) =>
  client(path, {
    method,
    headers: MUTATION_HEADERS,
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
    headers: MUTATION_HEADERS,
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
  const encodedId = enc(id);
  const first = await tryClient(`${BASE}/${encodedId}/probe`, {
    method: "POST",
    headers: MUTATION_HEADERS,
  });
  const finalResponse =
    first.status === 404
      ? await mutate(
          "POST",
          `${BASE}/${encodedId}/test`,
          "Couldn't test that Background Agent.",
        )
      : first;
  if (!finalResponse.ok)
    throw new Error(
      await readError(finalResponse, "Couldn't test that Background Agent."),
    );
  return unwrapProbe(await finalResponse.json().catch(() => null));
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

export async function listAgentGrants(
  id: string,
  signal?: AbortSignal,
): Promise<BackgroundAgentBotGrant[]> {
  const res = await tryJson(
    `${BASE}/${enc(id)}/grants`,
    "Couldn't load Bot grants for that Background Agent.",
    { signal },
  );
  return !res.missing && isObject(res.data) && Array.isArray(res.data.grants)
    ? (res.data.grants as BackgroundAgentBotGrant[])
    : [];
}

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

export async function listBotBackgroundAgents(
  botId: string,
  signal?: AbortSignal,
): Promise<BackgroundAgent[]> {
  const res = await tryJson(
    `/api/bots/${enc(botId)}/background-agents`,
    "Couldn't load Background Agents for this Bot.",
    { signal },
  );
  return !res.missing && isObject(res.data) && Array.isArray(res.data.agents)
    ? (res.data.agents as BackgroundAgent[])
    : [];
}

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
  if (!isObject(raw)) return {};
  const str = (k: string) => (typeof raw[k] === "string" ? raw[k] : undefined);
  const callbackToken = str("callbackToken");
  const webhookSecret = str("webhookSecret");
  const token = str("token") ?? callbackToken ?? webhookSecret;
  const issuedAt = str("issuedAt");
  const revoked = typeof raw.revoked === "boolean" ? raw.revoked : undefined;
  return {
    ...(token !== undefined ? { token } : {}),
    ...(callbackToken !== undefined ? { callbackToken } : {}),
    ...(webhookSecret !== undefined ? { webhookSecret } : {}),
    ...(issuedAt !== undefined ? { issuedAt } : {}),
    ...(revoked !== undefined ? { revoked } : {}),
  };
}

export async function listBackgroundAgentRegistry(
  signal?: AbortSignal,
): Promise<RegistryListResponse> {
  const res = await tryJson(
    `${BASE}/registry`,
    "Couldn't load the Background Agent registry.",
    { signal },
  );
  if (res.missing || !isObject(res.data) || !Array.isArray(res.data.manifests))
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

function normalizeDetectedLocalResponse(raw: unknown): DetectedLocalResponse {
  if (!isObject(raw)) return { detected: [] };
  const list = Array.isArray(raw.detected)
    ? raw.detected
    : Array.isArray(raw.binaries)
      ? raw.binaries
      : [];
  const scope =
    raw.scope === "local_host" || raw.scope === "desktop_only"
      ? raw.scope
      : undefined;
  return {
    detected: list as DetectedLocalAgent[],
    ...(scope !== undefined ? { scope } : {}),
    ...(typeof raw.cached === "boolean" ? { cached: raw.cached } : {}),
    ...(typeof raw.scannedAt === "string" || raw.scannedAt === null
      ? { scannedAt: raw.scannedAt }
      : {}),
  };
}

function normalizeSession(raw: BackgroundAgentSession): BackgroundAgentSession {
  if (!isObject(raw)) return raw;
  const rec = raw as Record<string, unknown>;
  const agentName =
    typeof rec.backgroundAgentName === "string" && rec.backgroundAgentName
      ? rec.backgroundAgentName
      : typeof rec.agentName === "string" && rec.agentName
        ? rec.agentName
        : "Background Agent";
  const botId = typeof rec.botId === "string" ? rec.botId : "";
  const botName =
    typeof rec.botName === "string" && rec.botName ? rec.botName : botId;
  const startedAt =
    typeof rec.startedAt === "string" && rec.startedAt
      ? rec.startedAt
      : typeof rec.createdAt === "string"
        ? rec.createdAt
        : new Date().toISOString();
  return { ...raw, backgroundAgentName: agentName, botName, startedAt };
}

async function fetchDetectedLocal(
  method: "GET" | "POST",
  fallback: string,
  signal?: AbortSignal,
): Promise<DetectedLocalResponse> {
  const res = await tryJson(`${BASE}/detect-local`, fallback, {
    method,
    ...(method === "POST" ? { headers: MUTATION_HEADERS } : {}),
    signal,
  });
  return res.missing
    ? { detected: [] }
    : normalizeDetectedLocalResponse(res.data);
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

const EMPTY_SESSIONS: BackgroundAgentSessionsResponse = {
  sessions: [],
  counts: { needsDecision: 0, running: 0, completed: 0, total: 0 },
};

export async function listBackgroundAgentSessions(
  options: {
    botId?: string;
    backgroundAgentId?: string;
    status?: string;
    limit?: number;
    signal?: AbortSignal;
  } = {},
): Promise<BackgroundAgentSessionsResponse> {
  const params = new URLSearchParams(
    Object.entries({
      botId: options.botId,
      backgroundAgentId: options.backgroundAgentId,
      status: options.status,
      limit: options.limit !== undefined ? String(options.limit) : undefined,
    }).filter((e): e is [string, string] => Boolean(e[1])),
  ).toString();
  const res = await tryJson(
    `${BASE}/sessions${params ? `?${params}` : ""}`,
    "Couldn't load Background Agent runs.",
    { signal: options.signal },
  );
  if (res.missing || !isObject(res.data)) return EMPTY_SESSIONS;
  return {
    sessions: Array.isArray(res.data.sessions)
      ? (res.data.sessions as BackgroundAgentSession[]).map(normalizeSession)
      : [],
    counts: isObject(res.data.counts)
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
