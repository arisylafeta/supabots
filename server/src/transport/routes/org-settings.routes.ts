import { z } from "zod";
import type { AuthenticatedActor } from "../../auth/types";
import type { SetupChecklist } from "../../setup/checklist-rows";
import * as O from "../org";
import * as S from "../schemas";

const route = O.tagOp("Organization settings");
const stopInactiveRes = z.object({
  stopped: z.array(z.string()),
  failed: z.array(z.unknown()),
});
const modelUsageRes = z.object({
  days: z.number(),
  totalTokens: z.number().optional(),
  totals: z.record(z.string(), z.unknown()).optional(),
  byModel: z.array(z.record(z.string(), z.unknown())).optional(),
});
const computerActionsRes = S.pageSchema(
  "computerActions",
  z.record(z.string(), z.unknown()),
);
const setupChecklistRes = z.object({
  audience: z.enum(["admin", "member"]),
  rows: z.array(z.record(z.string(), z.unknown())),
});

function mapSettings(snapshot: Record<string, unknown>) {
  const s = (snapshot.settings as Record<string, unknown> | undefined) ?? {};
  const mcp = Array.isArray(snapshot.mcpServers)
    ? (snapshot.mcpServers as Array<{ id: string; title: string; url: string }>)
    : [];
  const scim = (snapshot.scim as Record<string, unknown> | undefined) ?? {};
  const ma = s.modelAllowlist as
    | { enabled: boolean; models: string[] }
    | undefined;
  const mcpa = s.mcpAllowlist as
    | { enabled: boolean; servers: string[] }
    | undefined;
  const cm = snapshot.computerMode;
  const computerMode: "per-person" | "shared" | "none" | undefined =
    cm === "per-person" || cm === "shared" || cm === "none" ? cm : undefined;
  return {
    ssoRequired: Boolean(s.ssoRequired),
    actionRecording: Boolean(s.actionRecording),
    inactiveComputerDays:
      typeof s.inactiveComputerDays === "number" ? s.inactiveComputerDays : 0,
    modelAllowlist: ma ?? { enabled: false, models: [] as string[] },
    mcpAllowlist: mcpa ?? { enabled: false, servers: [] as string[] },
    skillSharing: Boolean(s.skillSharing),
    proactiveDailyRuns:
      typeof s.proactiveDailyRuns === "number" ? s.proactiveDailyRuns : 1,
    modelSelection: Boolean(s.modelSelection),
    context: {
      builtInModel:
        (snapshot.builtInModel as string | null | undefined) ?? null,
      directoryGroups: Array.isArray(snapshot.groups)
        ? (snapshot.groups as string[])
        : ([] as string[]),
      apps: mcp.map((x) => ({ id: x.id, title: x.title, url: x.url })),
      defaultDestinations: Array.isArray(snapshot.defaultDestinations)
        ? (snapshot.defaultDestinations as string[])
        : ([] as string[]),
      scim: {
        configured: Boolean(scim.configured),
        connectionId:
          typeof scim.connectionId === "string" ? scim.connectionId : "",
        baseUrl: typeof scim.baseUrl === "string" ? scim.baseUrl : null,
        rotating: Boolean(scim.rotating),
      },
      otel: (snapshot.otel as { configured: boolean } | undefined) ?? {
        configured: false,
      },
      actionRecordRetentionDays:
        typeof snapshot.actionRecordRetentionDays === "number"
          ? snapshot.actionRecordRetentionDays
          : 30,
      ...(computerMode ? { computerMode } : {}),
    },
  };
}

export interface OrgSettingsEnterprisePort {
  readOverview(): Promise<O.ServiceResultLike<Record<string, unknown>>>;
  updateSetting(
    actor: AuthenticatedActor,
    key: string,
    value: unknown,
  ): Promise<O.ServiceResultLike<unknown>>;
  stopInactiveComputers(): Promise<
    O.ServiceResultLike<Record<string, unknown>>
  >;
  readModelUsage(
    days: string | null,
  ): Promise<O.ServiceResultLike<Record<string, unknown>>>;
  readComputerActions(
    limit: string | null,
  ): Promise<O.ServiceResultLike<{ actions: unknown[] }>>;
}

export interface OrgSettingsRouteDeps {
  enterprise: OrgSettingsEnterprisePort;
  setup?: {
    read(role: string): Promise<SetupChecklist>;
    recheck(): Promise<void>;
  };
}

/** Org-scoped governance settings, model usage, computer actions & setup checklist (7 chained routes). */
export function createOrgSettingsRoutes(deps: OrgSettingsRouteDeps) {
  const { enterprise, setup } = deps;

  async function currentSettings() {
    const ov = await enterprise.readOverview();
    return mapSettings(ov.ok ? { ...ov.data } : {});
  }

  return O.orgFactory
    .createApp()
    .get(
      "/settings",
      route("getOrganizationSettings", S.orgSettingsSchema),
      O.adminOnly(),
      async (c) => c.json(await currentSettings(), 200),
    )
    .patch(
      "/settings",
      route(
        "updateOrganizationSettings",
        S.updateOrgSettingsInputSchema,
        S.orgSettingsSchema,
      ),
      O.adminOnly(),
      async (c) => {
        const body = await O.readJsonObject(c);
        if (!body)
          return O.badRequest(c, "Send a JSON object of settings to update.");
        const entries = Object.entries(body).filter(
          ([k, v]) => k !== "context" && v !== undefined,
        );
        if (entries.length === 0)
          return O.badRequest(c, "Provide at least one setting to update.");
        for (const [k, v] of entries) {
          const updated = await enterprise.updateSetting(c.var.actor, k, v);
          if (!updated.ok) return O.replyOutcome(c, updated);
        }
        return c.json(await currentSettings(), 200);
      },
    )
    .post(
      "/settings/stop-inactive-computers",
      route("stopInactiveComputers", stopInactiveRes),
      O.adminOnly(),
      async (c) => O.replyOutcome(c, await enterprise.stopInactiveComputers()),
    )
    .get(
      "/model-usage",
      route.list(
        "getModelUsage",
        modelUsageRes,
        z.object({ days: z.union([S.s, S.n]).optional() }),
      ),
      O.adminOnly(),
      async (c) =>
        O.replyOutcome(
          c,
          await enterprise.readModelUsage(c.req.query("days") ?? null),
        ),
    )
    .get(
      "/computer-actions",
      route.list(
        "listComputerActions",
        computerActionsRes,
        z.object({ limit: z.union([S.s, S.n]).optional() }),
      ),
      O.adminOnly(),
      async (c) =>
        O.replyOutcome(
          c,
          await enterprise.readComputerActions(c.req.query("limit") ?? null),
          (d) => ({ computerActions: d.actions, nextCursor: null }),
        ),
    )
    .get(
      "/setup-checklist",
      route("getSetupChecklist", setupChecklistRes),
      async (c) => {
        if (!setup)
          return O.problem(c, 503, "Setup checklist is not available.");
        try {
          return c.json(await setup.read(c.var.actor.role), 200);
        } catch {
          return O.problem(c, 503, "Couldn't check your setup. Try again.");
        }
      },
    )
    .post(
      "/setup-checklist/check",
      route("checkSetup", setupChecklistRes),
      async (c) => {
        if (!setup)
          return O.problem(c, 503, "Setup checklist is not available.");
        try {
          await setup.recheck();
          return c.json(await setup.read(c.var.actor.role), 200);
        } catch {
          return O.problem(c, 503, "Couldn't check your setup. Try again.");
        }
      },
    );
}

export type OrgSettingsRoutes = ReturnType<typeof createOrgSettingsRoutes>;
