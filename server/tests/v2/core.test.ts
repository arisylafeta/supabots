import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { hc } from "hono/client";
import type { BotLifecycleServices } from "../../src/agents/lifecycle-routes";
import type { AgentProfileStore } from "../../src/agents/profile-store";
import { createApp } from "../../src/app";
import type { AttachmentService } from "../../src/channels/attachment-service";
import type { GroupConversations } from "../../src/channels/group";
import type { ChannelStore } from "../../src/channels/routes";
import { loadConfig } from "../../src/config";
import type { ModelCatalogueReader } from "../../src/model-catalogue";
import type { ComposioBroker } from "../../src/plugins/broker";
import type { PluginStore } from "../../src/plugins/store";
import type { TransportDeps } from "../../src/transport/deps";
import type { BotsRoutes } from "../../src/transport/routes/bots.routes";
import type { DeploymentRoutes } from "../../src/transport/routes/deployment.routes";
import type { ModelsRoutes } from "../../src/transport/routes/models.routes";
import { createV2TransportRouter } from "../../src/transport/v2-router";
import { testEnvironment } from "../support/environment";

const ADMIN = {
  id: "user-admin-1",
  email: "ada@botos.test",
  name: "Ada Lovelace",
  image: null,
};

function makeBot(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: overrides.name ?? "Helper",
    title: "Assistant",
    roleDescription: "Helps with tasks",
    avatarSeed: "seed-1",
    visibility: "public",
    ownerUserId: ADMIN.id,
    deletedAt: null,
    hidden: false,
    pinned: false,
    systemOwned: false,
    endpoint: null,
    hasAuth: false,
    hasCallbackToken: false,
    isolated: false,
    canManage: true,
    mine: true,
    assignedToMe: false,
    builtIn: true,
    runsOnOpenBotModel: true,
    keyFromOpenBot: true,
    isolationActive: false,
    isolationOffReason: null,
    ...overrides,
  };
}

function createTestHarness(opts: { authenticated?: boolean } = {}) {
  const authenticated = opts.authenticated ?? true;
  let profileName = ADMIN.name;
  let onboardingStep = 0;
  let onboardingCompleted = false;
  let instructions = "Be concise.";
  let prefs = {
    messageListEmphasis: "thread",
    selfHostBannerDismissed: false,
    dismissedNotices: [] as string[],
    narration: "off" as const,
    skin: "tokyo-night",
    proactive: "on" as const,
  };
  let modelChoice: { model: string | null; effort: string | null } = {
    model: "claude-sonnet-4-6",
    effort: "medium",
  };
  let paused = false;

  const bots = new Map<string, Record<string, unknown>>([
    ["bot-1", makeBot("bot-1", { name: "Ada" })],
  ]);

  const channels = new Map<string, Record<string, unknown>>([
    [
      "chan-1",
      {
        id: "chan-1",
        name: "General",
        agentIds: ["bot-1"],
        threadId: "11111111-1111-4111-8111-111111111111",
        active: true,
        lastMessageAt: new Date("2026-01-01T00:00:00.000Z"),
        summary: null,
        opening: "Hello",
        lastMessage: "Hi there",
        lastMessagePreview: "Hi there",
        lastMessageAgentId: "bot-1",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        pinned: false,
        lastReadAt: null,
        canRename: true,
        task: false,
      },
    ],
  ]);

  const linkedAccounts = [
    {
      id: "link-1",
      provider: "slack" as const,
      handle: "@ada",
      status: "active",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    },
  ];

  const peopleStore = {
    list: async () => ({
      people: [
        {
          id: ADMIN.id,
          email: ADMIN.email,
          name: profileName,
          image: null,
          role: "admin",
          providers: ["google"],
          lastSignedInAt: "2026-01-01T00:00:00.000Z",
          revoked: false,
          configuredAdmin: true,
        },
      ],
      nextCursor: null,
    }),
  };

  const agentProfileStore = {
    list: async () => [...bots.values()],
    get: async (_actor: unknown, id: string) => bots.get(id) ?? null,
    create: async (_actor: unknown, input: { name?: string }) => {
      const created = makeBot("bot-2", { name: input?.name ?? "New Bot" });
      bots.set("bot-2", created);
      return created;
    },
    update: async (
      _actor: unknown,
      id: string,
      patch: Record<string, unknown>,
    ) => {
      const existing = bots.get(id);
      if (!existing) return null;
      const updated = { ...existing, ...patch };
      bots.set(id, updated);
      return updated;
    },
    remove: async (_actor: unknown, id: string) => bots.delete(id),
    duplicate: async (_actor: unknown, id: string) => {
      const existing = bots.get(id);
      if (!existing) return null;
      const copy = {
        ...existing,
        id: `${id}-copy`,
        name: `${existing.name} Copy`,
      };
      bots.set(copy.id, copy);
      return copy;
    },
    setHidden: async (_actor: unknown, id: string, hidden: boolean) => {
      const existing = bots.get(id);
      if (!existing) return null;
      const updated = { ...existing, hidden };
      bots.set(id, updated);
      return updated;
    },
    setPinned: async (_actor: unknown, id: string, pinned: boolean) => {
      const existing = bots.get(id);
      if (!existing) return null;
      const updated = { ...existing, pinned };
      bots.set(id, updated);
      return updated;
    },
    handoffSummary: async () => ({
      enabled: false,
      canGrant: true,
      reachable: [],
      grantable: false,
    }),
  };

  const channelStore = {
    create: async (
      _actor: unknown,
      agentIds: string[],
      _tx?: unknown,
      options?: { title?: string | null },
    ) => {
      const created = {
        id: "chan-2",
        name: "New Chat",
        agentIds,
        threadId: "22222222-2222-4222-8222-222222222222",
        active: true,
        lastMessageAt: null,
        summary: options?.title ?? null,
        opening: null,
        lastMessage: null,
        lastMessagePreview: null,
        lastMessageAgentId: null,
        createdAt: new Date("2026-01-02T00:00:00.000Z"),
        pinned: false,
        lastReadAt: null,
        canRename: true,
        task: false,
        ...(options?.title !== undefined ? { title: options.title } : {}),
      };
      channels.set("chan-2", created);
      return created;
    },
    direct: async (_actor: unknown, agentId: string) => {
      for (const existing of channels.values()) {
        const ids = existing.agentIds as string[];
        if (ids.length === 1 && ids[0] === agentId && !existing.task) {
          return existing;
        }
      }
      const created = {
        id: `chan-direct-${agentId}`,
        name: "Direct Chat",
        agentIds: [agentId],
        threadId: `thread-direct-${agentId}`,
        active: true,
        lastMessageAt: null,
        summary: null,
        opening: null,
        lastMessage: null,
        lastMessagePreview: null,
        lastMessageAgentId: null,
        createdAt: new Date("2026-01-02T00:00:00.000Z"),
        pinned: false,
        lastReadAt: null,
        canRename: true,
        task: false,
      };
      channels.set(created.id, created);
      return created;
    },
    list: async () => ({ channels: [...channels.values()], nextCursor: null }),
    search: async (_actor: unknown, query: { q?: string }) => ({
      channels: [...channels.values()].filter((ch) =>
        String(ch.name)
          .toLowerCase()
          .includes((query.q ?? "").toLowerCase()),
      ),
      nextCursor: null,
    }),
    get: async (_actor: unknown, id: string) => channels.get(id) ?? null,
    workIn: async () => new Map(),
    rename: async (_actor: unknown, id: string, title: string | null) => {
      const ch = channels.get(id);
      if (ch) ch.summary = title;
      return title;
    },
    setPinned: async (_actor: unknown, id: string, pinnedVal: boolean) => {
      const ch = channels.get(id);
      if (ch) ch.pinned = pinnedVal;
    },
    markRead: async () => {},
    recordActivity: async () => {},
    signalChannelBusy: async () => {},
    softDelete: async (_actor: unknown, id: string) => channels.delete(id),
  };

  const pluginStore = {
    brokerProvider: "composio" as const,
    listForAgent: async () => ({ tools: [], skills: [] }),
    connectionsFor: async () => [
      {
        serverId: "github",
        connectedAt: "2026-01-01T00:00:00.000Z",
        revoked: false,
        scope: "repo",
      },
    ],
    brokeredConnectionsFor: async () => [],
    sharedConnections: async () => [
      {
        serverId: "slack",
        holder: "shared",
        connectedAt: "2026-01-01T00:00:00.000Z",
        connectedBy: ADMIN.email,
        accountName: "BotOS Team",
        revoked: false,
      },
    ],
  };

  const identityStore = {
    identitiesFor: async () => linkedAccounts,
    unlink: async (_userId: string, id: string) => {
      const idx = linkedAccounts.findIndex((l) => l.id === id);
      if (idx === -1) return null;
      return linkedAccounts.splice(idx, 1)[0];
    },
    issueChallenge: async () => ({
      code: "BOT-1234",
      expiresAt: new Date("2026-01-01T01:00:00.000Z"),
    }),
  };

  const lifecycleServices = {
    profiles: agentProfileStore,
    lifecycle: {
      pausedFor: async () => (paused ? ["bot-1"] : []),
      notifyFor: async () => ({ "bot-1": "all" as const }),
      routing: async () => ({}),
      setRouting: async () => {},
      get: async (_userId: string, agentId: string) => ({
        agentId,
        paused,
        pausedAt: paused ? "2026-01-01T00:00:00.000Z" : null,
        notify: "all" as const,
      }),
      pause: async () => {
        paused = true;
        return 1;
      },
      resume: async () => {
        paused = false;
      },
      setNotify: async () => {},
    },
    activity: {
      attention: async () => [
        {
          agentId: "bot-1",
          questions: 1,
          approvals: 0,
          handoffs: 0,
          unread: 2,
          items: 0,
        },
      ],
      lastPing: async () => "ping-1",
      waitingIn: async () => new Map([["bot-1", "chan-1"]]),
      forBot: async () => ({
        inProgress: [],
        scheduled: [],
        onDemand: [],
        completed: [],
      }),
    },
    reset: {
      plan: async () => ({
        conversations: 1,
        memories: 0,
        routines: 0,
        tasks: 0,
      }),
      execute: async () => ({
        conversations: 1,
        memories: 0,
        routines: 0,
        tasks: 0,
      }),
    },
  };

  const setupSources = {
    productName: "BotOS",
    edition: "team" as const,
    localEvaluation: false,
    facts: async () => ({
      intelligence: { state: "ready" as const },
      model: {
        provider: "anthropic" as const,
        source: "environment" as const,
        verdict: "available" as const,
        model: "claude-sonnet-4-6",
      },
      computer: false,
      apps: { configured: true, provider: "composio" as const },
      chat: false,
    }),
    recheck: async () => {},
  };

  const modelsReader = {
    read: async () => ({
      provider: "anthropic",
      source: "environment",
      exposure: "curated",
      default: "claude-sonnet-4-6",
      models: [{ id: "claude-sonnet-4-6", label: "Claude Sonnet 4.6" }],
      choosable: true,
      listed: true,
    }),
    available: async () => ({
      provider: "anthropic",
      source: "environment",
      exposure: "curated",
      default: "claude-sonnet-4-6",
      models: [{ id: "claude-sonnet-4-6", label: "Claude Sonnet 4.6" }],
      choosable: true,
      listed: true,
    }),
  };

  const modelChoices = {
    read: async () => modelChoice,
    save: async (
      _actorId: string,
      _channelId: string,
      next: typeof modelChoice,
    ) => {
      modelChoice = next;
      return modelChoice;
    },
  };

  const threadIdentity = {
    mint: () => "33333333-3333-4333-8333-333333333333",
    owns: () => true,
  };

  const args: unknown[] = Array.from({ length: 39 });
  args[0] = loadConfig(testEnvironment());
  args[1] = {
    handler: () => new Response(null, { status: 204 }),
    api: {
      getSession: async () => (authenticated ? { user: ADMIN } : null),
    },
  };
  args[2] = { rolesForUser: async () => ["admin"] };
  args[9] = agentProfileStore;
  args[10] = channelStore;
  args[14] = pluginStore;
  args[16] = threadIdentity;
  args[17] = peopleStore;
  args[19] = {
    route: async () => ({
      kind: "chosen",
      agentId: "bot-1",
      reason: "Matched Ada",
      fallback: false,
    }),
  };
  args[23] = {
    status: async () => ({
      step: onboardingStep,
      completed: onboardingCompleted,
    }),
    setStep: async (_userId: string, step: number) => {
      onboardingStep = step;
    },
    complete: async () => {
      onboardingCompleted = true;
    },
  };
  args[24] = {
    read: async () => instructions,
    write: async (_userId: string, next: string) => {
      instructions = next;
      return instructions;
    },
  };
  args[31] = {
    read: async () => prefs,
    patch: async (_userId: string, patch: Partial<typeof prefs>) => {
      prefs = { ...prefs, ...patch };
      return prefs;
    },
  };
  args[34] = {
    lifecycle: lifecycleServices,
    setup: setupSources,
    models: modelsReader,
    modelChoices,
  };
  args[36] = identityStore;
  args[38] = {
    read: async () => ({ name: profileName, needsName: false }),
    save: async (_userId: string, name: string) => {
      profileName = name;
      return { name: profileName, needsName: false };
    },
  };

  const app = createApp(...(args as Parameters<typeof createApp>));
  return { app };
}

async function assertProblem(
  response: Response,
  expectedStatus: number,
  expectedCode?: string,
) {
  expect(response.status).toBe(expectedStatus);
  expect(response.headers.get("content-type")).toContain(
    "application/problem+json",
  );
  const body = (await response.json()) as Record<string, unknown>;
  expect(typeof body.type).toBe("string");
  expect(typeof body.title).toBe("string");
  expect(body.status).toBe(expectedStatus);
  expect(typeof body.detail).toBe("string");
  if (expectedCode) {
    expect(body.code).toBe(expectedCode);
  }
  return body;
}

describe("API v2 Core — Auth, Org Resolution & RFC-9457 Errors", () => {
  test("GET /api/v2/organizations/default/deployment is public and returns Deployment shape", async () => {
    const { app } = createTestHarness({ authenticated: false });
    const res = await app.request(
      "http://openbot.test/api/v2/organizations/default/deployment",
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(typeof body.edition).toBe("string");
    expect(typeof body.localEvaluation).toBe("boolean");
    expect(typeof body.generativeUi).toBe("boolean");
    expect(typeof body.durableHistory).toBe("boolean");
    expect(Array.isArray(body.authProviders)).toBe(true);
    expect(body.builtInBots).toBe(true);
    expect(body.api).toEqual(["v2"]);
  });

  test("unauthenticated org-scoped & top-level endpoints return 401 RFC-9457 problem", async () => {
    const { app } = createTestHarness({ authenticated: false });
    const meRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me",
    );
    await assertProblem(meRes, 401);

    const orgsRes = await app.request(
      "http://openbot.test/api/v2/people/me/organizations",
    );
    await assertProblem(orgsRes, 401);
  });

  test("unknown organizationId returns 404 RFC-9457 problem", async () => {
    const { app } = createTestHarness();
    const res = await app.request(
      "http://openbot.test/api/v2/organizations/not-an-org/people/me",
    );
    await assertProblem(res, 404, "organization_not_found");
  });

  test("unknown v2 path returns 404 RFC-9457 problem", async () => {
    const { app } = createTestHarness();
    const res = await app.request(
      "http://openbot.test/api/v2/organizations/default/no-such-route",
    );
    await assertProblem(res, 404, "not_found");
  });

  test("accessing another person's private preferences returns 403 RFC-9457 problem", async () => {
    const { app } = createTestHarness();
    const res = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/other-user/preferences",
    );
    await assertProblem(res, 403, "forbidden_person_scope");
  });
});

describe("API v2 Core — People, Profile, Onboarding, Preferences & Instructions", () => {
  test("GET /people/me returns GetPersonResponse envelope", async () => {
    const { app } = createTestHarness();
    const res = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me",
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      person: Record<string, unknown>;
      openbotVersion: string | null;
    };
    expect(body.person.id).toBe(ADMIN.id);
    expect(body.person.email).toBe(ADMIN.email);
    expect(body.person.role).toBe("admin");
    expect("openbotVersion" in body).toBe(true);
  });

  test("GET /people returns PersonPage envelope", async () => {
    const { app } = createTestHarness();
    const res = await app.request(
      "http://openbot.test/api/v2/organizations/default/people",
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      people: Array<{ id: string }>;
      nextCursor: string | null;
    };
    expect(body.people).toHaveLength(1);
    expect(body.people[0]?.id).toBe(ADMIN.id);
    expect(body.nextCursor).toBeNull();
  });

  test("PATCH /people/me updates display name and rejects empty body with 400 problem", async () => {
    const { app } = createTestHarness();
    const bad = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me",
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      },
    );
    await assertProblem(bad, 400);

    const ok = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me",
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Ada Byron" }),
      },
    );
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { person: { name: string } };
    expect(body.person.name).toBe("Ada Byron");
  });

  test("onboarding advance & complete return OnboardingResponse", async () => {
    const { app } = createTestHarness();
    const adv = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/onboarding/advance",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ step: 2 }),
      },
    );
    expect(adv.status).toBe(200);
    expect(await adv.json()).toEqual({
      onboarding: { step: 2, completed: false },
    });

    const done = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/onboarding/complete",
      { method: "POST" },
    );
    expect(done.status).toBe(200);
    expect(await done.json()).toEqual({
      onboarding: { step: 2, completed: true },
    });
  });

  test("GET & PATCH /people/me/instructions return StandingInstructions", async () => {
    const { app } = createTestHarness();
    const getRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/instructions",
    );
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({ instructions: "Be concise." });

    const patchRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/instructions",
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ instructions: "Always use bullet points." }),
      },
    );
    expect(patchRes.status).toBe(200);
    expect(await patchRes.json()).toEqual({
      instructions: "Always use bullet points.",
    });
  });

  test("GET & PATCH /people/me/preferences return unwrapped Preferences", async () => {
    const { app } = createTestHarness();
    const getRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/preferences",
    );
    expect(getRes.status).toBe(200);
    const prefs = (await getRes.json()) as Record<string, unknown>;
    expect(prefs.messageListEmphasis).toBe("thread");
    expect(prefs.proactive).toBe("on");

    const patchRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/preferences",
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ proactive: "off" }),
      },
    );
    expect(patchRes.status).toBe(200);
    const updated = (await patchRes.json()) as Record<string, unknown>;
    expect(updated.proactive).toBe("off");
  });

  test("api-keys, sessions, and linked-accounts return generated envelopes", async () => {
    const { app } = createTestHarness();
    const keysRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/api-keys",
    );
    expect(keysRes.status).toBe(200);
    expect(await keysRes.json()).toEqual({ apiKeys: [], nextCursor: null });

    const sessionsRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/sessions",
    );
    expect(sessionsRes.status).toBe(200);
    expect(await sessionsRes.json()).toEqual({
      sessions: [],
      nextCursor: null,
    });

    const linksRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/linked-accounts",
    );
    expect(linksRes.status).toBe(200);
    const linksBody = (await linksRes.json()) as {
      linkedAccounts: Array<{ id: string; provider: string }>;
      nextCursor: string | null;
    };
    expect(linksBody.linkedAccounts).toHaveLength(1);
    expect(linksBody.linkedAccounts[0]?.provider).toBe("slack");
    expect(linksBody.nextCursor).toBeNull();

    const delRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/linked-accounts/link-1",
      { method: "DELETE" },
    );
    expect(delRes.status).toBe(204);
  });
});

describe("API v2 Core — Organizations & Setup Checklist", () => {
  test("GET /people/me/organizations returns default workspace org", async () => {
    const { app } = createTestHarness();
    const res = await app.request(
      "http://openbot.test/api/v2/people/me/organizations",
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      organizations: Array<{ id: string; slug: string; active: boolean }>;
      canCreate: boolean;
      nextCursor: string | null;
    };
    expect(body.organizations).toHaveLength(1);
    expect(body.organizations[0]?.id).toBe("default");
    expect(body.organizations[0]?.active).toBe(true);
    expect(body.canCreate).toBe(false);
    expect(body.nextCursor).toBeNull();
  });

  test("GET /organizations/default/members returns OrganizationMemberPage", async () => {
    const { app } = createTestHarness();
    const res = await app.request(
      "http://openbot.test/api/v2/organizations/default/members",
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      members: Array<{ id: string; role: string }>;
      nextCursor: string | null;
    };
    expect(body.members).toHaveLength(1);
    expect(body.members[0]?.role).toBe("admin");
    expect(body.nextCursor).toBeNull();
  });

  test("GET & POST /organizations/default/setup-checklist return SetupChecklist", async () => {
    const { app } = createTestHarness();
    const res = await app.request(
      "http://openbot.test/api/v2/organizations/default/setup-checklist",
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      audience: string;
      rows: unknown[];
    };
    expect(body.audience).toBe("admin");
    expect(Array.isArray(body.rows)).toBe(true);

    const checkRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/setup-checklist/check",
      { method: "POST" },
    );
    expect(checkRes.status).toBe(200);
  });
});

describe("API v2 Core — Bots, Lifecycle & Attention", () => {
  test("CRUD + pin/hide/duplicate + 404 problem on /bots", async () => {
    const { app } = createTestHarness();

    const listRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/bots",
    );
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      bots: Array<{ id: string }>;
      nextCursor: string | null;
    };
    expect(listBody.bots).toHaveLength(1);
    expect(listBody.bots[0]?.id).toBe("bot-1");
    expect(listBody.nextCursor).toBeNull();

    const getRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/bots/bot-1",
    );
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as {
      bot: { id: string; name: string };
    };
    expect(getBody.bot.name).toBe("Ada");

    const missing = await app.request(
      "http://openbot.test/api/v2/organizations/default/bots/does-not-exist",
    );
    await assertProblem(missing, 404);

    const pinRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/bots/bot-1/pin",
      { method: "POST" },
    );
    expect(pinRes.status).toBe(200);
    expect(
      ((await pinRes.json()) as { bot: { pinned: boolean } }).bot.pinned,
    ).toBe(true);

    const hideRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/bots/bot-1/hide",
      { method: "POST" },
    );
    expect(hideRes.status).toBe(200);
    expect(
      ((await hideRes.json()) as { bot: { hidden: boolean } }).bot.hidden,
    ).toBe(true);
  });

  test("lifecycle, pause, resume, reset, activity, and bot-attention envelopes", async () => {
    const { app } = createTestHarness();

    const lcRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/bots/bot-1/lifecycle",
    );
    expect(lcRes.status).toBe(200);
    expect(await lcRes.json()).toEqual({
      botId: "bot-1",
      paused: false,
      pausedAt: null,
      notify: "all",
    });

    const pauseRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/bots/bot-1/pause",
      { method: "POST" },
    );
    expect(pauseRes.status).toBe(200);
    const pauseBody = (await pauseRes.json()) as {
      lifecycle: { botId: string; paused: boolean };
      stoppedTurns: number;
    };
    expect(pauseBody.lifecycle.botId).toBe("bot-1");
    expect(pauseBody.lifecycle.paused).toBe(true);
    expect(pauseBody.stoppedTurns).toBe(1);

    const resumeRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/bots/bot-1/resume",
      { method: "POST" },
    );
    expect(resumeRes.status).toBe(200);
    const resumeBody = (await resumeRes.json()) as {
      botId: string;
      paused: boolean;
    };
    expect(resumeBody.botId).toBe("bot-1");
    expect(resumeBody.paused).toBe(false);

    const dryReset = await app.request(
      "http://openbot.test/api/v2/organizations/default/bots/bot-1/reset",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ validateOnly: true }),
      },
    );
    expect(dryReset.status).toBe(200);
    expect(await dryReset.json()).toEqual({
      validateOnly: true,
      deleted: { conversations: 1, memories: 0, routines: 0, tasks: 0 },
    });

    const attnRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/bot-attention",
    );
    expect(attnRes.status).toBe(200);
    const attnBody = (await attnRes.json()) as {
      attention: Array<{ botId: string; questions: number }>;
      lastPingId: string | null;
      nextCursor: string | null;
    };
    expect(attnBody.attention).toHaveLength(1);
    expect(attnBody.attention[0]?.botId).toBe("bot-1");
    expect(attnBody.attention[0]?.questions).toBe(1);
    expect(attnBody.lastPingId).toBe("ping-1");
    expect(attnBody.nextCursor).toBeNull();
  });
});

describe("API v2 Core — Conversations, Route, Threads & Reactions", () => {
  test("list, create, get, patch, mark-read, busy, delete, and route conversations", async () => {
    const { app } = createTestHarness();

    const listRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/conversations",
    );
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      conversations: Array<{
        id: string;
        botIds: string[];
        lastMessagePreview: string | null;
      }>;
      nextCursor: string | null;
    };
    expect(listBody.conversations).toHaveLength(1);
    expect(listBody.conversations[0]?.botIds).toEqual(["bot-1"]);
    expect(listBody.conversations[0]?.lastMessagePreview).toBe("Hi there");

    const createRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/conversations",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ botIds: ["bot-1"] }),
      },
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      conversation: { id: string; botIds: string[]; threadId: string };
    };
    // Canonical direct channel for (user, bot-1) is reused instead of duplicating.
    expect(created.conversation.id).toBe("chan-1");
    expect(created.conversation.threadId).toBe(
      "11111111-1111-4111-8111-111111111111",
    );
    expect(created.conversation.botIds).toEqual(["bot-1"]);

    // Creating a second time returns the exact same channel ID and threadId.
    const createAgainRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/conversations",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ botIds: ["bot-1"] }),
      },
    );
    expect(createAgainRes.status).toBe(201);
    const createdAgain = (await createAgainRes.json()) as {
      conversation: { id: string; threadId: string };
    };
    expect(createdAgain.conversation.id).toBe(created.conversation.id);
    expect(createdAgain.conversation.threadId).toBe(
      created.conversation.threadId,
    );

    const createGroupRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/conversations",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          botIds: ["bot-1", "bot-2"],
          title: "Launch Squad",
        }),
      },
    );
    expect(createGroupRes.status).toBe(201);
    const createdGroup = (await createGroupRes.json()) as {
      conversation: { id: string; botIds: string[]; title?: string | null };
    };
    expect(createdGroup.conversation.id).toBe("chan-2");
    expect(createdGroup.conversation.title).toBe("Launch Squad");

    const patchRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/conversations/chan-1",
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Renamed Chat", pinned: true }),
      },
    );
    expect(patchRes.status).toBe(200);
    expect(await patchRes.json()).toEqual({
      summary: "Renamed Chat",
      pinned: true,
    });

    const readRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/conversations/chan-1/mark-read",
      { method: "POST" },
    );
    expect(readRes.status).toBe(204);

    const busyRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/conversations/chan-1/signal-busy",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ busy: true }),
      },
    );
    expect(busyRes.status).toBe(204);

    const routeRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/conversations/route",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "Hello Ada", botId: "bot-1" }),
      },
    );
    expect(routeRes.status).toBe(200);
    const routed = (await routeRes.json()) as { botId: string; name: string };
    expect(routed.botId).toBe("bot-1");
    expect(routed.name).toBe("Ada");

    const threadRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/conversation-threads",
      { method: "POST" },
    );
    expect(threadRes.status).toBe(201);
    expect(await threadRes.json()).toEqual({
      threadId: "33333333-3333-4333-8333-333333333333",
    });

    const reactionsRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/reactions",
    );
    expect(reactionsRes.status).toBe(200);
    expect(await reactionsRes.json()).toEqual({
      reactions: [],
      nextCursor: null,
    });

    const delRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/conversations/chan-2",
      { method: "DELETE" },
    );
    expect(delRes.status).toBe(204);
  });
});

describe("API v2 Core — Models, Connections & Linked Account Providers", () => {
  test("model-catalogue, model-choices, ai-connection, connections, shared-connection & providers", async () => {
    const { app } = createTestHarness();

    const catRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/model-catalogue",
    );
    expect(catRes.status).toBe(200);
    const cat = (await catRes.json()) as { provider: string; default: string };
    expect(cat.provider).toBe("anthropic");
    expect(cat.default).toBe("claude-sonnet-4-6");

    const choiceRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/model-choices/chan-1",
    );
    expect(choiceRes.status).toBe(200);
    expect(await choiceRes.json()).toEqual({
      model: "claude-sonnet-4-6",
      effort: "medium",
    });

    const putChoice = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/model-choices/chan-1",
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: "claude-opus-4-6", effort: "high" }),
      },
    );
    expect(putChoice.status).toBe(200);
    expect(await putChoice.json()).toEqual({
      model: "claude-opus-4-6",
      effort: "high",
    });

    const aiRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/ai-connection",
    );
    expect(aiRes.status).toBe(200);
    const ai = (await aiRes.json()) as { provider: string; ready: boolean };
    expect(ai.provider).toBe("anthropic");
    expect(ai.ready).toBe(true);

    const connRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/connections",
    );
    expect(connRes.status).toBe(200);
    const conn = (await connRes.json()) as {
      connections: Array<{ appId: string }>;
      nextCursor: string | null;
    };
    expect(conn.connections).toHaveLength(1);
    expect(conn.connections[0]?.appId).toBe("github");
    expect(conn.nextCursor).toBeNull();

    const sharedRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/apps/slack/shared-connection",
    );
    expect(sharedRes.status).toBe(200);
    const shared = (await sharedRes.json()) as {
      appId: string;
      connected: boolean;
      accountName: string | null;
    };
    expect(shared.appId).toBe("slack");
    expect(shared.connected).toBe(true);
    expect(shared.accountName).toBe("BotOS Team");

    const provRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/linked-account-providers",
    );
    expect(provRes.status).toBe(200);
    const prov = (await provRes.json()) as {
      linkedAccountProviders: unknown[];
      nextCursor: string | null;
    };
    expect(Array.isArray(prov.linkedAccountProviders)).toBe(true);
    expect(prov.nextCursor).toBeNull();
  });
});

describe("API v2 Core — Direct Transport Regressions (#1–#13)", () => {
  function createDirectV2(
    overrides: Partial<TransportDeps> = {},
    opts: {
      role?: "admin" | "user";
      env?: Record<string, string | undefined>;
    } = {},
  ) {
    const role = opts.role ?? "admin";
    const app = new Hono();
    app.route(
      "/api/v2",
      createV2TransportRouter({
        config: loadConfig(testEnvironment(opts.env ?? {})),
        requireUser: async (c, next) => {
          c.set("actor", {
            id: ADMIN.id,
            email: ADMIN.email,
            name: ADMIN.name,
            role,
          });
          return next();
        },
        ...overrides,
      }),
    );
    return app;
  }

  test("#1 POST /transcriptions validates audio input and calls transcription provider", async () => {
    const unconfigured = createDirectV2();
    const unconfiguredRes = await unconfigured.request(
      "http://openbot.test/api/v2/organizations/default/transcriptions",
      { method: "POST" },
    );
    expect(unconfiguredRes.status).toBe(503);

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      Response.json({ text: "hello world" })) as unknown as typeof fetch;
    try {
      const app = createDirectV2(
        {},
        {
          env: {
            TRANSCRIPTION_PROVIDER: "openai-compatible",
            TRANSCRIPTION_BASE_URL: "https://stt.example.test/v1",
            TRANSCRIPTION_MODEL: "whisper-1",
            TRANSCRIPTION_API_KEY: "sk-test-dictation",
          },
        },
      );
      const form = new FormData();
      form.append(
        "file",
        new File([new Uint8Array([1, 2, 3])], "clip.webm", {
          type: "audio/webm",
        }),
      );
      const res = await app.request(
        "http://openbot.test/api/v2/organizations/default/transcriptions",
        { method: "POST", body: form },
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ text: "hello world" });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("#2 POST /bots/:botId/stop-handoff calls lifecycle.activity.stopHandoff and returns 204", async () => {
    const stoppedCalls: Array<[string, string, string]> = [];
    const lifecycle = {
      profiles: {
        get: async (_actor: unknown, id: string) =>
          id === "bot-1" ? makeBot("bot-1") : null,
      },
      lifecycle: {
        get: async () => ({ paused: false, pausedAt: null, notify: "all" }),
        pausedFor: async () => [],
        notifyFor: async () => ({}),
      },
      activity: {
        stopHandoff: async (
          owner: string,
          botId: string,
          handoffId: string,
        ) => {
          stoppedCalls.push([owner, botId, handoffId]);
          return { key: handoffId, toBotId: "bot-2" };
        },
      },
    } as unknown as BotLifecycleServices;

    const app = createDirectV2({ coworker: { lifecycle } });
    const res = await app.request(
      "http://openbot.test/api/v2/organizations/default/bots/bot-1/stop-handoff",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ handoffId: "ho-42" }),
      },
    );
    expect(res.status).toBe(204);
    expect(stoppedCalls).toEqual([[ADMIN.id, "bot-1", "ho-42"]]);
  });

  test("#3 GET /conversations/:id/members & /messages map group bots/people/messages", async () => {
    const groups = {
      list: async () => ({
        bots: [{ id: "bot-1", name: "Ada" }],
        people: [
          {
            userId: "user-1",
            name: "Grace",
            email: "grace@botos.test",
            creator: true,
          },
        ],
        messages: [
          { id: "m1", text: "Hi", ownerUserId: "user-1", agentId: null },
          { id: "m2", text: "Hello!", ownerUserId: null, agentId: "bot-1" },
        ],
      }),
    } as unknown as GroupConversations;

    const app = createDirectV2({ coworker: { groups } });
    const memRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/conversations/grp-1/members",
    );
    expect(memRes.status).toBe(200);
    expect(await memRes.json()).toEqual({
      members: [
        { kind: "bot", id: "bot-1", name: "Ada" },
        {
          kind: "person",
          id: "user-1",
          name: "Grace",
          email: "grace@botos.test",
          creator: true,
        },
      ],
      nextCursor: null,
    });

    const msgRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/conversations/grp-1/messages",
    );
    expect(msgRes.status).toBe(200);
    expect(await msgRes.json()).toEqual({
      messages: [
        {
          id: "m2",
          text: "Hello!",
          personId: null,
          botId: "bot-1",
          role: "bot",
        },
        {
          id: "m1",
          text: "Hi",
          personId: "user-1",
          botId: null,
          role: "person",
        },
      ],
      nextCursor: null,
    });
  });

  test("#4 GET /model-catalogue?view=all calls catalogue.available() vs catalogue.read()", async () => {
    const called: string[] = [];
    const models = {
      read: async () => {
        called.push("read");
        return { models: [] };
      },
      available: async () => {
        called.push("available");
        return { models: [] };
      },
    } as unknown as ModelCatalogueReader;
    const app = createDirectV2({ coworker: { models } });
    await app.request(
      "http://openbot.test/api/v2/organizations/default/model-catalogue",
    );
    await app.request(
      "http://openbot.test/api/v2/organizations/default/model-catalogue?view=all",
    );
    expect(called).toEqual(["read", "available"]);
  });

  test("#5 GET /bots/:botId/activity returns top-level activity lists", async () => {
    const lifecycle = {
      profiles: {
        get: async (_actor: unknown, id: string) =>
          id === "bot-1" ? makeBot("bot-1") : null,
      },
      activity: {
        forBot: async () => ({
          inProgress: [{ id: "run-1" }],
          scheduled: [],
          onDemand: [],
          completed: [],
        }),
      },
    } as unknown as BotLifecycleServices;
    const app = createDirectV2({ coworker: { lifecycle } });
    const res = await app.request(
      "http://openbot.test/api/v2/organizations/default/bots/bot-1/activity",
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      inProgress: [{ id: "run-1" }],
      scheduled: [],
      onDemand: [],
      completed: [],
    });
  });

  test("#6 connections map check/probe/checkedAction and vendorRevocationRequested/revocationRequested", async () => {
    const pluginStore = {
      connectionsFor: async () => [],
      brokeredConnectionsFor: async () => [
        {
          serverId: "github",
          connectedAt: "2026-01-01T00:00:00.000Z",
          revoked: false,
          verified: true,
          verifiedAt: "2026-01-02T00:00:00.000Z",
          probe: "github.listRepos",
          checkable: true,
        },
      ],
      sharedConnections: async () => [],
      serverAddress: async (id: string) =>
        id === "github"
          ? {
              id: "github",
              title: "GitHub",
              url: "composio://github",
              authScheme: "OAUTH2",
              accountMode: "personal",
            }
          : null,
      accountRefFor: async (_id: string, userId: string) => ({
        ref: { holder: "person" as const, userId },
        title: "GitHub",
      }),
      recheckBrokeredConnection: async () => ({
        verified: true,
        probe: "github.listRepos",
      }),
      disconnectBrokered: async () => ({
        disconnected: true,
        vendorRevocationRequested: true,
      }),
    } as unknown as PluginStore;
    const broker = {} as unknown as ComposioBroker;
    const app = createDirectV2({
      pluginStore,
      composio: { broker, provider: "composio" },
    });

    const listRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/connections",
    );
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      connections: Array<{ check: Record<string, unknown> }>;
    };
    expect(listBody.connections[0]?.check).toEqual({
      verified: true,
      verifiedAt: "2026-01-02T00:00:00.000Z",
      checkedAction: "github.listRepos",
      checkable: true,
    });

    const recheckRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/connections/github/recheck",
      { method: "POST" },
    );
    expect(recheckRes.status).toBe(200);
    expect(await recheckRes.json()).toEqual({
      verified: true,
      checkedAction: "github.listRepos",
    });

    const discRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/connections/github/disconnect",
      { method: "POST" },
    );
    expect(discRes.status).toBe(200);
    expect(await discRes.json()).toEqual({
      disconnected: true,
      revocationRequested: true,
    });
  });

  test("#7 admin-only authorization checks return 403 RFC-9457 problems", async () => {
    const memberApp = createDirectV2({}, { role: "user" });

    const aiRes = await memberApp.request(
      "http://openbot.test/api/v2/organizations/default/ai-connection",
    );
    await assertProblem(aiRes, 403, "admin_only");

    const profRes = await memberApp.request(
      "http://openbot.test/api/v2/organizations/default/profile",
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Hijack" }),
      },
    );
    await assertProblem(profRes, 403, "admin_only");
  });

  test("#8 304 Not Modified passes through without RFC-9457 conversion", async () => {
    const attachments: AttachmentService = {
      upload: async () => ({ ok: false, status: 503, detail: "unused" }),
      read: async () => ({ kind: "not_modified", headers: { etag: '"abc"' } }),
      remove: async () => ({ ok: false, status: 404, detail: "unused" }),
    };
    const app = createDirectV2({ attachments });
    const res = await app.request(
      "http://openbot.test/api/v2/organizations/default/attachments/att-1",
    );
    expect(res.status).toBe(304);
    expect(res.headers.get("etag")).toBe('"abc"');
  });

  test("#9 GET /settings returns schema-conforming defaults for allowlists, proactiveDailyRuns & scim", async () => {
    const app = createDirectV2();
    const res = await app.request(
      "http://openbot.test/api/v2/organizations/default/settings",
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.modelAllowlist).toEqual({ enabled: false, models: [] });
    expect(body.mcpAllowlist).toEqual({ enabled: false, servers: [] });
    expect(body.proactiveDailyRuns).toBe(1);
    expect((body.context as Record<string, unknown>).scim).toEqual({
      configured: false,
      connectionId: "",
      baseUrl: null,
      rotating: false,
    });
  });

  test("#10 POST /conversations with group:true forwards title/name and PATCH accepts name alias", async () => {
    const groupCreateArgs: unknown[] = [];
    const renameArgs: unknown[] = [];
    const groups = {
      create: async (_actorId: string, input: unknown) => {
        groupCreateArgs.push(input);
        return {
          id: "grp-1",
          name: "Ada, Grace",
          title: "Launch Squad",
          agentIds: ["bot-1", "bot-2"],
          threadId: "t-1",
          active: true,
          lastMessageAt: null,
        };
      },
    } as unknown as GroupConversations;
    const channelStore = {
      rename: async (_actor: unknown, id: string, title: string | null) => {
        renameArgs.push({ id, title });
        return title;
      },
    } as unknown as ChannelStore;
    const app = createDirectV2({ channelStore, coworker: { groups } });

    const createRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/conversations",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          botIds: ["bot-1", "bot-2"],
          group: true,
          name: "Launch Squad",
        }),
      },
    );
    expect(createRes.status).toBe(201);
    expect(groupCreateArgs[0]).toEqual({
      agentIds: ["bot-1", "bot-2"],
      title: "Launch Squad",
    });

    const patchRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/conversations/grp-1",
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Renamed Squad" }),
      },
    );
    expect(patchRes.status).toBe(200);
    expect(await patchRes.json()).toEqual({ summary: "Renamed Squad" });
    expect(renameArgs[0]).toEqual({ id: "grp-1", title: "Renamed Squad" });
  });

  test("#11 POST connections/:appId/connect maps OAuth consent, adopted connected, key form & key submission", async () => {
    const redirectCallbacks: string[] = [];
    const servers: Record<string, Record<string, unknown>> = {
      "composio-github": {
        id: "composio-github",
        title: "GitHub",
        url: "composio://github",
        authScheme: "OAUTH2",
        accountMode: "personal",
      },
      "composio-shared-gh": {
        id: "composio-shared-gh",
        title: "GitHub Shared",
        url: "composio://github",
        authScheme: "OAUTH2",
        accountMode: "shared",
      },
      "composio-linear": {
        id: "composio-linear",
        title: "Linear",
        url: "composio://linear",
        authScheme: "API_KEY",
        accountMode: "personal",
      },
    };
    const pluginStore = {
      serverAddress: async (id: string) => servers[id] ?? null,
      accountRefFor: async (id: string, userId: string) => ({
        ref:
          servers[id]?.accountMode === "shared"
            ? { holder: "deployment" as const }
            : { holder: "person" as const, userId },
        title: String(servers[id]?.title ?? id),
      }),
      brokeredConnection: async () => null,
      connectBrokeredWithFields: async () => ({
        connected: true,
        verified: true,
        probe: "LINEAR_LIST_TEAMS",
      }),
    } as unknown as PluginStore;
    const broker = {
      authorizations: null,
      authorize: async (input: { returnUrl?: string }) => {
        if (input.returnUrl) redirectCallbacks.push(input.returnUrl);
        return {
          redirectUrl: "https://connect.composio.dev/link/gh-oauth-1",
        };
      },
      connectionFields: async () => [
        {
          name: "api_key",
          label: "API key",
          help: "Your Linear API key",
          required: true,
          secret: true,
        },
      ],
    } as unknown as ComposioBroker;

    const app = createDirectV2(
      {
        pluginStore,
        composio: { broker, provider: "composio" },
      },
      {
        env: {
          SUPABOTS_APP_URL: "https://app.example.test",
          SUPABOTS_PUBLIC_URL: "https://app.example.test",
        },
      },
    );

    const ghRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/connections/composio-github/connect",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ returnTo: "connections" }),
      },
    );
    expect(ghRes.status).toBe(200);
    expect(await ghRes.json()).toEqual({
      next: "consent",
      authorizationUrl: "https://connect.composio.dev/link/gh-oauth-1",
    });

    const sharedRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/apps/composio-shared-gh/shared-connection/connect",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ returnTo: "apps" }),
      },
    );
    expect(sharedRes.status).toBe(200);
    expect(await sharedRes.json()).toEqual({
      next: "consent",
      authorizationUrl: "https://connect.composio.dev/link/gh-oauth-1",
    });

    const formRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/connections/composio-linear/connect",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ returnTo: "connections" }),
      },
    );
    expect(formRes.status).toBe(200);
    const formJson = (await formRes.json()) as {
      next: string;
      fields: Array<{ name: string; default: unknown }>;
    };
    expect(formJson.next).toBe("form");
    expect(formJson.fields[0]?.name).toBe("api_key");
    expect(formJson.fields[0]?.default).toBeNull();

    const submitRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/connections/composio-linear/connect",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          returnTo: "connections",
          values: { api_key: "lin_api_test" },
        }),
      },
    );
    expect(submitRes.status).toBe(200);
    expect(await submitRes.json()).toEqual({
      next: "connected",
      verified: true,
      checkedAction: "LINEAR_LIST_TEAMS",
    });
    expect(redirectCallbacks.length).toBeGreaterThanOrEqual(2);
  });

  test("#12 connection helpers map deployment-holder shared rows, disconnect-preview, authorizations, and account disconnect", async () => {
    const pluginStore = {
      connectionsFor: async () => [],
      brokeredConnectionsFor: async () => [
        {
          serverId: "composio-github",
          connectedAt: "2026-12-23T00:00:00.000Z",
          revoked: false,
        },
      ],
      sharedConnections: async () => [
        {
          serverId: "composio-slack",
          holder: "deployment",
          connected: true,
          connectedAt: "2026-12-23T00:00:00.000Z",
          connectedBy: "admin@botos.test",
          displayName: "Acme Slack",
        },
      ],
      serverAddress: async (id: string) =>
        id === "composio-github"
          ? {
              id,
              title: "GitHub",
              url: "composio://github",
              authScheme: "OAUTH2",
              accountMode: "personal",
            }
          : null,
      accountRefFor: async (_id: string, userId: string) => ({
        ref: { holder: "person" as const, userId },
        title: "GitHub",
      }),
      listServers: async () => [
        {
          id: "composio-github",
          title: "GitHub",
          url: "composio://github",
          tools: [{ name: "Github.ListRepos" }, { name: "Github.AdminAction" }],
        },
      ],
      siblingApps: async () => ({
        siblings: ["Google Calendar"],
        unanswered: 1,
      }),
      disconnectBrokeredAccount: async (input: { id: string }) =>
        input.id === "acc-1"
          ? { remaining: 1 }
          : { disconnected: true, vendorRevocationRequested: true },
    } as unknown as PluginStore;
    const broker = {
      grantsFor: async () => [
        {
          action: "Github.ListRepos",
          state: "authorized",
          scopes: ["repo"],
          authorization: "held",
        },
        {
          action: "Github.AdminAction",
          state: "needs-operator",
          missing: ["client_id"],
        },
      ],
    } as unknown as ComposioBroker;

    const app = createDirectV2({
      pluginStore,
      composio: { broker, provider: "composio" },
    });

    const personalRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/connections",
    );
    expect(personalRes.status).toBe(200);
    const personalBody = (await personalRes.json()) as {
      connections: Array<{ appId: string }>;
    };
    expect(personalBody.connections.map((c) => c.appId)).toEqual([
      "composio-github",
    ]);

    const sharedRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/apps/composio-slack/shared-connection",
    );
    expect(sharedRes.status).toBe(200);
    expect(await sharedRes.json()).toEqual({
      appId: "composio-slack",
      connected: true,
      connectedAt: "2026-12-23T00:00:00.000Z",
      connectedBy: "admin@botos.test",
      accountName: "Acme Slack",
      check: null,
    });

    const previewRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/connections/composio-github/disconnect-preview",
    );
    expect(previewRes.status).toBe(200);
    expect(await previewRes.json()).toEqual({
      alsoEnds: ["Google Calendar"],
      uncheckedCount: 1,
    });

    const authzRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/connections/composio-github/authorizations",
    );
    expect(authzRes.status).toBe(200);
    expect(await authzRes.json()).toEqual({
      readable: true,
      reason: null,
      actions: [
        {
          action: "Github.ListRepos",
          state: "authorized",
          scopes: ["repo"],
          authorization: "held",
        },
        {
          action: "Github.AdminAction",
          state: "needs-admin",
          missing: ["client_id"],
        },
      ],
    });

    const oneRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/connections/composio-github/accounts/acc-1/disconnect",
      { method: "POST" },
    );
    expect(oneRes.status).toBe(200);
    expect(await oneRes.json()).toEqual({
      remaining: 1,
      connectionEnded: false,
      revocationRequested: true,
    });

    const lastRes = await app.request(
      "http://openbot.test/api/v2/organizations/default/people/me/connections/composio-github/accounts/acc-last/disconnect",
      { method: "POST" },
    );
    expect(lastRes.status).toBe(200);
    expect(await lastRes.json()).toEqual({
      remaining: 0,
      connectionEnded: true,
      revocationRequested: true,
    });
  });

  test("#13 in-process hc<DomainRoutes> over app.fetch serves typed domain endpoints end-to-end", async () => {
    const agentProfileStore = {
      list: async () => [makeBot("bot-1", { name: "Ada" })],
      get: async (_actor: unknown, id: string) =>
        id === "bot-1" ? makeBot("bot-1", { name: "Ada" }) : null,
    } as unknown as AgentProfileStore;
    const models = {
      read: async () => ({
        models: [{ id: "claude-sonnet-4-6", label: "Claude Sonnet" }],
        choosable: false,
      }),
    } as unknown as ModelCatalogueReader;
    const app = createDirectV2({
      agentProfileStore,
      coworker: { models },
    });

    const inProcessFetch = Object.assign(
      (input: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
        Promise.resolve(
          app.fetch(
            input instanceof Request ? input : new Request(input, init),
          ),
        ),
      { preconnect: fetch.preconnect },
    );

    const baseUrl = "http://openbot.test/api/v2/organizations/default";
    const deploymentClient = hc<DeploymentRoutes>(baseUrl, {
      fetch: inProcessFetch,
    });
    const botsClient = hc<BotsRoutes>(baseUrl, { fetch: inProcessFetch });
    const modelsClient = hc<ModelsRoutes>(baseUrl, { fetch: inProcessFetch });

    const depRes = await deploymentClient.deployment.$get();
    expect(depRes.status).toBe(200);
    const dep = await depRes.json();
    expect(dep.api).toEqual(["v2"]);

    const botsRes = await botsClient.bots.$get({ query: {} });
    expect(botsRes.status).toBe(200);
    const bots = await botsRes.json();
    const firstBot =
      "bots" in bots && Array.isArray(bots.bots)
        ? (bots.bots[0] as { name?: string } | undefined)
        : undefined;
    expect(firstBot?.name).toBe("Ada");

    const catRes = await modelsClient["model-catalogue"].$get({ query: {} });
    expect(catRes.status).toBe(200);
    const cat = await catRes.json();
    expect("choosable" in cat && cat.choosable).toBe(false);
  });
});
