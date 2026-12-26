import { afterEach, describe, expect, test } from "bun:test";
import { Hono } from "hono";
import {
  type EnterpriseControls,
  setEnterpriseControlsForTest,
} from "../../src/admin/controls";
import { HeadlessToolSuspension } from "../../src/chat/headless-tools";
import { loadConfig } from "../../src/config";
import type { TransportDeps } from "../../src/transport/deps";
import * as z from "./support/schemas";
import { createV2TransportRouter } from "../../src/transport/v2-router";
import { testEnvironment } from "../support/environment";
import {
  ADMIN,
  assertProblem,
  createExtensionHarness,
  expectSchema,
  MEMBER,
  ORG,
} from "./support/extension-harness";

/**
 * `/api/v2` Capabilities, Approvals, Approval rules, Boundaries and Network policies
 * (`server/src/transport/routes/{capabilities,network-policies,boundaries,approvals-*}.routes.ts`).
 */

afterEach(() => {
  setEnterpriseControlsForTest(undefined);
});

const CREATED = "2026-01-01T00:00:00.000Z";

function createDirectAdapter(
  deps: Partial<TransportDeps> = {},
  as: "admin" | "member" = "admin",
) {
  const user = as === "admin" ? ADMIN : MEMBER;
  const app = new Hono();
  app.route(
    "/api/v2",
    createV2TransportRouter({
      config: loadConfig(testEnvironment()),
      requireUser: async (c, next) => {
        c.set("actor", {
          id: user.id,
          email: user.email,
          name: user.name,
          role: as === "admin" ? "admin" : "user",
        });
        return next();
      },
      ...deps,
    }),
  );
  const call = (method: string, path: string, body?: unknown) =>
    app.request(`${ORG}${path}`, {
      method,
      ...(body !== undefined
        ? {
            body: JSON.stringify(body),
            headers: { "content-type": "application/json" },
          }
        : {}),
    });
  return { app, call };
}

function installFakeEnterprise(opts: {
  removedNetwork?: boolean;
  setCapability?: (input: Record<string, unknown>) => Promise<void>;
} = {}) {
  const capChanges: Array<Record<string, unknown>> = [];
  const networkRows: Array<{
    scopeKind: string;
    scopeId: string;
    mode: string;
    rules: unknown[];
    locked: boolean;
    updatedBy: string | null;
    updatedAt: string;
  }> = [
    {
      scopeKind: "group",
      scopeId: "engineering",
      mode: "allowlist_only",
      rules: [{ type: "domain", value: "github.com" }],
      locked: false,
      updatedBy: ADMIN.email,
      updatedAt: CREATED,
    },
    {
      scopeKind: "organization",
      scopeId: "",
      mode: "defaults_plus_allowlist",
      rules: [],
      locked: true,
      updatedBy: null,
      updatedAt: CREATED,
    },
  ];
  let removedFlag = opts.removedNetwork ?? true;

  const controls = {
    store: {
      capabilityRows: async () => [
        {
          scopeKind: "role",
          scopeId: "user",
          capability: "useBots",
          allowed: false,
        },
        {
          scopeKind: "role",
          scopeId: "admin",
          capability: "useBots",
          allowed: true,
        },
        {
          scopeKind: "group",
          scopeId: "engineering",
          capability: "useBots",
          allowed: true,
        },
      ],
      settings: async () => ({}),
      groups: async () => ["engineering"],
      networkPolicies: async () => networkRows,
      setCapability: async (input: Record<string, unknown>) => {
        capChanges.push(input);
        if (opts.setCapability) await opts.setCapability(input);
      },
      setNetworkPolicy: async (input: {
        scopeKind: string;
        scopeId: string;
        mode: string;
        rules: unknown[];
        locked: boolean;
      }) => {
        const idx = networkRows.findIndex(
          (r) => r.scopeKind === input.scopeKind && r.scopeId === input.scopeId,
        );
        const next = {
          ...input,
          updatedBy: ADMIN.email,
          updatedAt: CREATED,
        };
        if (idx >= 0) networkRows[idx] = next;
        else networkRows.push(next);
      },
      removeNetworkPolicy: async () => removedFlag,
      member: async () => ({ role: "user", groups: [] }),
    },
    deps: {
      database: {
        select: () => ({
          from: () => Promise.resolve([]),
        }),
      },
      auditStore: { insert: async () => {} },
      env: {},
    },
    snapshot: () => undefined,
    refresh: async () => {},
    pushNetworkPolicies: async () => {},
    capabilitiesFor: async () => ({
      useBots: true,
      createBots: true,
      cloudBrowser: true,
      cloudNetwork: true,
      isolatedComputers: true,
      hostAccess: true,
      proactive: true,
      recording: true,
      shareSkills: true,
    }),
  } as unknown as EnterpriseControls;

  setEnterpriseControlsForTest(controls);
  return {
    capChanges,
    setRemoved: (v: boolean) => {
      removedFlag = v;
    },
  };
}

const approval = {
  id: "appr-1",
  ownerUserId: ADMIN.id,
  status: "pending",
  decision: null,
  result: null,
  createdAt: CREATED,
  decidedAt: null,
  consumedAt: null,
  completedAt: null,
  action: {
    botId: "bot-1",
    toolRef: "gmail.send",
    effect: "send",
    scope: "*",
    threadId: "thread-1",
    toolCallId: "call-1",
  },
};

const personRule = {
  id: "rule-1",
  ownerUserId: ADMIN.id,
  botId: "*",
  toolRef: "gmail.send",
  effect: "*",
  scope: "*",
  behaviour: "ask",
  revokedAt: null,
  createdAt: CREATED,
};

const teamRule = {
  id: "team-1",
  botId: "*",
  toolRef: "github.*",
  effect: "*",
  scope: "*",
  behaviour: "allow",
  createdBy: ADMIN.email,
  revokedAt: null,
  createdAt: CREATED,
};

const inbox = {
  enabled: true,
  requests: [approval],
  rules: [personRule, { ...personRule, id: "rule-old", revokedAt: CREATED }],
  teamRules: [teamRule],
  conversationGrants: [
    {
      id: "grant-1",
      threadId: "thread-1",
      botId: "bot-1",
      toolRef: "gmail.send",
      effect: "send",
      scope: "*",
      createdAt: CREATED,
    },
  ],
  preferences: { enabled: true, autoReview: false, hostCommands: "allow" },
  team: {
    enforceAutoReview: false,
    customRulesEnabled: true,
    hostCommandsCap: "ask",
    actionKinds: { payments: "ask" },
  },
  hostCommands: "ask",
  questions: [
    {
      id: "q-1",
      botId: "bot-1",
      conversationBotId: "bot-1",
      threadId: "thread-1",
      question: "Which repo?",
      createdAt: CREATED,
    },
  ],
};

function fakeApprovals(
  overrides: Record<string, unknown> = {},
): NonNullable<NonNullable<TransportDeps["coworker"]>["approvals"]> {
  return {
    inbox: async () => inbox,
    decide: async () => ({ id: "appr-1", status: "approved" }),
    answerQuestion: async () => ({ id: "q-1", queued: true }),
    dismissQuestion: async () => ({ id: "q-1", dismissed: true }),
    createRule: async () => personRule,
    updateRule: async () => personRule,
    revoke: async () => {},
    revokeRule: async () => {},
    revokeConversationGrant: async () => {},
    setPreferences: async (_u: string, p: Record<string, unknown>) => ({
      ...inbox.preferences,
      ...p,
    }),
    setTeamSettings: async (_u: string, p: Record<string, unknown>) => ({
      ...inbox.team,
      ...p,
    }),
    createTeamRule: async () => teamRule,
    updateTeamRule: async () => teamRule,
    revokeTeamRule: async () => {},
    asksEveryStep: async () => false,
    setAsksEveryStep: async () => {},
    frontendAction: async () => ({ ok: true }),
    ...overrides,
  } as unknown as NonNullable<
    NonNullable<TransportDeps["coworker"]>["approvals"]
  >;
}

describe("API v2 Capabilities — permission switches", () => {
  test("GET /capabilities maps rows (user role → member) into ListCapabilitiesResponse", async () => {
    installFakeEnterprise();
    const { call } = createDirectAdapter();
    const body = await expectSchema<{
      capabilities: Array<Record<string, unknown>>;
    }>(await call("GET", "/capabilities"), z.ListCapabilitiesResponse);
    expect(body.capabilities[0]).toMatchObject({
      id: "useBots",
      roles: { member: false, admin: true },
      groups: { engineering: true },
    });
  });

  test("GET /capabilities answers every default where no enterprise controls are installed", async () => {
    const { call } = createExtensionHarness();
    const body = await expectSchema<{ capabilities: unknown[] }>(
      await call("GET", "/capabilities"),
      z.ListCapabilitiesResponse,
    );
    expect(body.capabilities.length).toBeGreaterThan(5);
  });

  test("a member is refused the switches with a 403 problem", async () => {
    const { call } = createExtensionHarness({ as: "member" });
    await assertProblem(await call("GET", "/capabilities"), 403, "admin_only");
    await assertProblem(
      await call("POST", "/capabilities/translate", { text: "x" }),
      403,
      "admin_only",
    );
    await assertProblem(
      await call("POST", "/capabilities/batch-update", { changes: [] }),
      403,
      "admin_only",
    );
  });

  test("POST /capabilities/translate and /preview return 410 gone problems (never 404)", async () => {
    const { call } = createExtensionHarness();
    await assertProblem(
      await call("POST", "/capabilities/translate", { text: "x" }),
      410,
    );
    await assertProblem(
      await call("POST", "/capabilities/preview", { changes: [] }),
      410,
    );
  });

  test("POST /capabilities/batch-update saves changes directly through enterprise controls", async () => {
    const { capChanges } = installFakeEnterprise();
    const { call } = createDirectAdapter();
    const body = await expectSchema<{ saved: unknown[] }>(
      await call("POST", "/capabilities/batch-update", {
        changes: [
          {
            scopeKind: "organization",
            capability: "proactive",
            allowed: false,
          },
        ],
      }),
      z.BatchUpdateCapabilitiesResponse,
    );
    expect(body.saved).toEqual([
      { scopeKind: "organization", capability: "proactive", allowed: false },
    ]);
    expect(capChanges).toHaveLength(1);
  });

  test("PATCH /capabilities/:id writes each level and answers the switch", async () => {
    const { capChanges } = installFakeEnterprise();
    const { call } = createDirectAdapter();
    await expectSchema(
      await call("PATCH", "/capabilities/useBots", {
        organization: true,
        roles: { member: false },
      }),
      z.UpdateCapabilityResponse,
    );
    expect(capChanges).toEqual([
      expect.objectContaining({
        scopeKind: "organization",
        capability: "useBots",
        allowed: true,
      }),
      expect.objectContaining({
        scopeKind: "role",
        scopeId: "user",
        capability: "useBots",
        allowed: false,
      }),
    ]);
  });

  test("PATCH /capabilities/:id on an unknown switch is a 404 problem", async () => {
    const { call } = createDirectAdapter();
    await assertProblem(
      await call("PATCH", "/capabilities/flying", { organization: true }),
      404,
      "capability_not_found",
    );
  });

  test("GET /people/me/capabilities answers defaults, unenforced, without controls", async () => {
    const { call } = createExtensionHarness({ as: "member" });
    const body = await expectSchema<{ enforced: boolean }>(
      await call("GET", "/people/me/capabilities"),
      z.GetPersonCapabilitiesResponse,
    );
    expect(body.enforced).toBe(false);
  });

  test("a member reading somebody else's permissions is refused", async () => {
    const { call } = createExtensionHarness({ as: "member" });
    await assertProblem(
      await call("GET", `/people/${ADMIN.id}/capabilities`),
      403,
      "admin_only",
    );
  });
});

describe("API v2 Network policies", () => {
  test("GET /network-policies lists the organization first with v2 ids", async () => {
    installFakeEnterprise();
    const { call } = createDirectAdapter();
    const body = await expectSchema<{
      networkPolicies: Array<{ id: string }>;
    }>(await call("GET", "/network-policies"), z.ListNetworkPoliciesResponse);
    expect(body.networkPolicies.map((policy) => policy.id)).toEqual([
      "organization",
      "group:engineering",
    ]);
  });

  test("GET /network-policies is an empty page without controls", async () => {
    const { call } = createExtensionHarness();
    const body = await expectSchema(
      await call("GET", "/network-policies"),
      z.ListNetworkPoliciesResponse,
    );
    expect(body).toEqual({ networkPolicies: [], nextCursor: null });
  });

  test("PUT /network-policies/group:<name> saves directly and answers the policy", async () => {
    installFakeEnterprise();
    const { call } = createDirectAdapter();
    const body = await expectSchema<{ id: string }>(
      await call("PUT", "/network-policies/group:engineering", {
        mode: "allowlist_only",
        rules: [{ type: "domain", value: "github.com" }],
        locked: false,
      }),
      z.ReplaceNetworkPolicyResponse,
    );
    expect(body.id).toBe("group:engineering");
  });

  test("DELETE /network-policies/:id answers 204, and 404 for one never set", async () => {
    const { setRemoved } = installFakeEnterprise({ removedNetwork: true });
    const { call } = createDirectAdapter();
    const ok = await call("DELETE", "/network-policies/group:engineering");
    expect(ok.status).toBe(204);
    setRemoved(false);
    await assertProblem(
      await call("DELETE", "/network-policies/group:engineering"),
      404,
      "network_policy_not_found",
    );
  });

  test("retired network translate & replay routes return 410 gone", async () => {
    const { call } = createDirectAdapter();
    await assertProblem(
      await call("POST", "/network-policies/translate", { text: "allow github" }),
      410,
    );
    await assertProblem(
      await call("POST", "/network-policies/replay", {
        scopeKind: "organization",
        mode: "allowlist_only",
        rules: [],
        locked: false,
      }),
      410,
    );
  });
});

describe("API v2 Boundaries", () => {
  test("GET /boundaries reads the computer policy with labels", async () => {
    const { call } = createDirectAdapter({
      computerGateway: {} as TransportDeps["computerGateway"],
      computerPolicy: {
        get: () => ({ mode: "dry-run", deny: ["false"], allow: ["true"], labels: {} }),
      } as unknown as TransportDeps["computerPolicy"],
    });
    const body = await expectSchema(
      await call("GET", "/boundaries"),
      z.GetBoundariesResponse,
    );
    expect(body).toEqual({
      mode: "dry-run",
      deny: ["false"],
      allow: ["true"],
      labels: {},
    });
  });

  test("GET /boundaries without a computer answers the default boundary", async () => {
    const { call } = createExtensionHarness();
    const body = await expectSchema(
      await call("GET", "/boundaries"),
      z.GetBoundariesResponse,
    );
    expect(body).toMatchObject({ mode: "enforce", deny: [], allow: ["true"] });
  });

  test("PUT /boundaries without a computer is a 503 problem", async () => {
    const { call } = createExtensionHarness();
    await assertProblem(
      await call("PUT", "/boundaries", {
        mode: "enforce",
        deny: [],
        allow: [],
      }),
      503,
      "computers_unavailable",
    );
  });

  test("POST /boundaries/replay dry-runs against auditReader history", async () => {
    const limits: number[] = [];
    const { call } = createDirectAdapter({
      computerGateway: {} as TransportDeps["computerGateway"],
      computerPolicy: {
        get: () => ({ mode: "enforce", deny: [], allow: ["true"], labels: {} }),
      } as unknown as TransportDeps["computerPolicy"],
      auditReader: {
        list: async (q: { limit?: number }) => {
          if (q.limit) limits.push(q.limit);
          return { events: [], nextCursor: null };
        },
      } as unknown as TransportDeps["auditReader"],
    });
    const body = await expectSchema(
      await call("POST", "/boundaries/replay", {
        boundaries: { mode: "enforce", deny: [], allow: ["true"] },
        limit: 50,
      }),
      z.ReplayBoundariesResponse,
    );
    expect(body).toEqual({
      scanned: 0,
      wouldRefuse: 0,
      wouldAllow: 0,
      unchanged: 0,
      changes: [],
    });
    expect(limits).toEqual([50]);
  });

  test("a member is refused the boundaries", async () => {
    const { call } = createExtensionHarness({ as: "member" });
    await assertProblem(await call("GET", "/boundaries"), 403, "admin_only");
  });
});

describe("API v2 Approvals — the person's own", () => {
  test("GET /people/me/approvals, questions, conversation grants and rules read the inbox", async () => {
    const { call } = createDirectAdapter({
      coworker: { approvals: fakeApprovals() },
    });
    const approvals = await expectSchema<{ approvals: unknown[] }>(
      await call("GET", "/people/me/approvals"),
      z.ListApprovalsResponse,
    );
    expect(approvals.approvals).toHaveLength(1);
    await expectSchema(
      await call("GET", "/people/me/questions"),
      z.ListQuestionsResponse,
    );
    await expectSchema(
      await call("GET", "/people/me/conversation-grants"),
      z.ListConversationGrantsResponse,
    );
    const rules = await expectSchema<{ approvalRules: Array<{ id: string }> }>(
      await call("GET", "/people/me/approval-rules"),
      z.ListPersonApprovalRulesResponse,
    );
    expect(rules.approvalRules.map((rule) => rule.id)).toEqual(["rule-1"]);
    const preferences = await expectSchema(
      await call("GET", "/people/me/approval-preferences"),
      z.GetApprovalPreferencesResponse,
    );
    expect(preferences).toEqual({
      enabled: true,
      autoReview: false,
      hostCommands: "allow",
      effectiveHostCommands: "ask",
    });
  });

  test("POST decide calls approvals.decide directly and answers the decided approval", async () => {
    const decisions: Array<{ id: string; decision: string }> = [];
    const { call } = createDirectAdapter({
      coworker: {
        approvals: fakeApprovals({
          decide: async (_u: string, id: string, decision: string) => {
            decisions.push({ id, decision });
            return { id, status: "approved" };
          },
        }),
      },
    });
    await expectSchema(
      await call("POST", "/people/me/approvals/appr-1/decide", {
        decision: "allow_once",
      }),
      z.DecideApprovalResponse,
    );
    expect(decisions).toEqual([{ id: "appr-1", decision: "allow_once" }]);
  });

  test("respond maps continueHere; dismiss and deletes answer 204", async () => {
    const { call } = createDirectAdapter({
      coworker: { approvals: fakeApprovals() },
    });
    const body = await expectSchema(
      await call("POST", "/people/me/questions/q-1/respond", {
        response: "openbot",
      }),
      z.RespondToQuestionResponse,
    );
    expect(body).toEqual({ id: "q-1", continueHere: false });
    expect(
      (await call("POST", "/people/me/questions/q-1/dismiss")).status,
    ).toBe(204);
    expect(
      (await call("DELETE", "/people/me/approval-rules/rule-1")).status,
    ).toBe(204);
    expect(
      (await call("DELETE", "/people/me/conversation-grants/grant-1")).status,
    ).toBe(204);
  });

  test("POST /people/me/approval-rules answers 201 with the rule", async () => {
    const { call } = createDirectAdapter({
      coworker: { approvals: fakeApprovals() },
    });
    await expectSchema(
      await call("POST", "/people/me/approval-rules", {
        botId: "*",
        toolRef: "gmail.send",
        effect: "*",
        scope: "*",
        behaviour: "ask",
      }),
      z.CreatePersonApprovalRuleResponse,
      201,
    );
  });

  test("computer-steps maps waiting suspension and done result directly", async () => {
    let waiting = true;
    const { call } = createDirectAdapter({
      coworker: {
        approvals: fakeApprovals({
          frontendAction: async () => {
            if (waiting) {
              throw new HeadlessToolSuspension("Asks first.", {
                kind: "approval",
                requestId: "appr-9",
                toolCallId: "c",
                summary: "Asks first.",
              });
            }
            return { ok: true };
          },
        }),
      },
    });
    const conversation = {
      runId: "r",
      threadId: "t",
      toolCallId: "c",
      toolName: "computer_click",
      messages: [],
      context: [],
    };
    const first = await expectSchema(
      await call("POST", "/people/me/computer-steps", {
        botId: "bot-1",
        conversation,
      }),
      z.RunComputerStepResponse,
    );
    expect(first).toEqual({
      outcome: "waiting",
      approvalId: "appr-9",
      reason: "Asks first.",
    });
    waiting = false;
    const second = await expectSchema(
      await call("POST", "/people/me/computer-steps", {
        botId: "bot-1",
        conversation,
      }),
      z.RunComputerStepResponse,
    );
    expect(second).toEqual({ outcome: "done", result: { ok: true } });
  });

  test("another person's approvals are refused with forbidden_person_scope", async () => {
    const { call } = createExtensionHarness();
    await assertProblem(
      await call("GET", `/people/${MEMBER.id}/approvals`),
      403,
      "forbidden_person_scope",
    );
  });

  test("without approvals configured, reads are empty and writes are a 503 problem", async () => {
    const { call } = createExtensionHarness();
    const approvals = await expectSchema(
      await call("GET", "/people/me/approvals"),
      z.ListApprovalsResponse,
    );
    expect(approvals).toEqual({ approvals: [], nextCursor: null });
    const mode = await expectSchema(
      await call("GET", "/people/me/approval-modes/thread-1"),
      z.GetApprovalModeResponse,
    );
    expect(mode).toEqual({ asksEveryStep: false });
    await assertProblem(
      await call("POST", "/people/me/approvals/appr-1/decide", {
        decision: "deny",
      }),
      503,
      "approvals_unavailable",
    );
  });
});

describe("API v2 Approval rules & settings — the organization's", () => {
  test("GET /approval-settings and /approval-rules read the inbox for any member", async () => {
    const { call } = createDirectAdapter(
      { coworker: { approvals: fakeApprovals() } },
      "member",
    );
    const settings = await expectSchema(
      await call("GET", "/approval-settings"),
      z.GetApprovalSettingsResponse,
    );
    expect(settings).toMatchObject({
      hostCommandsCap: "ask",
      actionKinds: { payments: "ask" },
    });
    await expectSchema(
      await call("GET", "/approval-rules"),
      z.ListApprovalRulesResponse,
    );
  });

  test("approval settings and rules default where approvals are not configured", async () => {
    const { call } = createExtensionHarness({ as: "member" });
    await expectSchema(
      await call("GET", "/approval-settings"),
      z.GetApprovalSettingsResponse,
    );
    const rules = await expectSchema(
      await call("GET", "/approval-rules"),
      z.ListApprovalRulesResponse,
    );
    expect(rules).toEqual({ approvalRules: [], nextCursor: null });
  });

  test("writes to the organization's rules are admin only", async () => {
    const { call } = createExtensionHarness({ as: "member" });
    await assertProblem(
      await call("POST", "/approval-rules", { toolRef: "x", behaviour: "ask" }),
      403,
      "admin_only",
    );
    await assertProblem(
      await call("PATCH", "/approval-settings", { enforceAutoReview: true }),
      403,
      "admin_only",
    );
  });

  test("POST /approval-rules creates a team rule and retired batch/replay/translate return 410 gone", async () => {
    const { call } = createDirectAdapter({
      coworker: { approvals: fakeApprovals() },
    });
    const rule = {
      botId: "*",
      toolRef: "github.*",
      effect: "*",
      scope: "*",
      behaviour: "allow",
    };
    await expectSchema(
      await call("POST", "/approval-rules", rule),
      z.CreateApprovalRuleResponse,
      201,
    );
    await assertProblem(
      await call("POST", "/approval-rules/batch-create", { rules: [rule] }),
      410,
      "gone",
    );
    await assertProblem(
      await call("POST", "/approval-rules/replay", { rules: [rule] }),
      410,
      "gone",
    );
    await assertProblem(
      await call("POST", "/approval-rules/translate", { text: "Allow GitHub" }),
      410,
      "gone",
    );
  });
});
