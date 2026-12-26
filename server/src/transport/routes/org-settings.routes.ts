import { z } from "zod";
import type { AuthenticatedActor } from "../../auth/types";
import * as O from "../org";

const route = O.tagOp("Organization settings");

function mapSettings(snapshot: Record<string, unknown>) {
  const s = (snapshot.settings as Record<string, unknown> | undefined) ?? {};
  const mcp = Array.isArray(snapshot.mcpServers)
    ? (snapshot.mcpServers as Array<{ id: string; title: string; url: string }>)
    : [];
  const scim = (snapshot.scim as Record<string, unknown> | undefined) ?? {};
  return {
    ssoRequired: Boolean(s.ssoRequired),
    actionRecording: Boolean(s.actionRecording),
    inactiveComputerDays:
      typeof s.inactiveComputerDays === "number" ? s.inactiveComputerDays : 0,
    modelAllowlist: s.modelAllowlist ?? { enabled: false, models: [] },
    mcpAllowlist: s.mcpAllowlist ?? { enabled: false, servers: [] },
    skillSharing: Boolean(s.skillSharing),
    proactiveDailyRuns:
      typeof s.proactiveDailyRuns === "number" ? s.proactiveDailyRuns : 1,
    modelSelection: Boolean(s.modelSelection),
    context: {
      builtInModel:
        (snapshot.builtInModel as string | null | undefined) ?? null,
      directoryGroups: Array.isArray(snapshot.groups) ? snapshot.groups : [],
      apps: mcp.map((x) => ({ id: x.id, title: x.title, url: x.url })),
      defaultDestinations: Array.isArray(snapshot.defaultDestinations)
        ? snapshot.defaultDestinations
        : [],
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
    read(
      role: string,
    ): Promise<{ audience: "admin" | "member"; rows: unknown[] }>;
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
      route("getOrganizationSettings"),
      O.adminOnly(),
      async (c) => c.json(await currentSettings(), 200),
    )
    .patch(
      "/settings",
      route("updateOrganizationSettings"),
      O.adminOnly(),
      async (c) => {
        const body = await O.readJsonObject(c);
        if (!body)
          return O.problem(c, 400, "Send a JSON object of settings to update.");
        const entries = Object.entries(body).filter(
          ([k, v]) => k !== "context" && v !== undefined,
        );
        if (entries.length === 0)
          return O.problem(c, 400, "Provide at least one setting to update.");
        for (const [k, v] of entries) {
          const updated = await enterprise.updateSetting(c.var.actor, k, v);
          if (!updated.ok)
            return O.problem(
              c,
              updated.status,
              updated.detail ?? updated.error ?? "Request failed.",
              { code: updated.code },
            );
        }
        return c.json(await currentSettings(), 200);
      },
    )
    .post(
      "/settings/stop-inactive-computers",
      route("stopInactiveComputers"),
      O.adminOnly(),
      async (c) => O.replyOutcome(c, await enterprise.stopInactiveComputers()),
    )
    .get(
      "/model-usage",
      route("getModelUsage", {
        querySchema: z.object({ days: z.string().optional() }),
      }),
      O.adminOnly(),
      async (c) =>
        O.replyOutcome(
          c,
          await enterprise.readModelUsage(c.req.query("days") ?? null),
        ),
    )
    .get(
      "/computer-actions",
      route("listComputerActions", {
        querySchema: z.object({ limit: z.string().optional() }),
      }),
      O.adminOnly(),
      async (c) =>
        O.replyOutcome(
          c,
          await enterprise.readComputerActions(c.req.query("limit") ?? null),
          (d) => ({
            computerActions: d.actions,
            nextCursor: null,
          }),
        ),
    )
    .get("/setup-checklist", route("getSetupChecklist"), async (c) => {
      if (!setup) return O.problem(c, 503, "Setup checklist is not available.");
      try {
        return c.json(await setup.read(c.var.actor.role), 200);
      } catch {
        return O.problem(c, 503, "Couldn't check your setup. Try again.");
      }
    })
    .post("/setup-checklist/check", route("checkSetup"), async (c) => {
      if (!setup) return O.problem(c, 503, "Setup checklist is not available.");
      try {
        await setup.recheck();
        return c.json(await setup.read(c.var.actor.role), 200);
      } catch {
        return O.problem(c, 503, "Couldn't check your setup. Try again.");
      }
    });
}

export type OrgSettingsRoutes = ReturnType<typeof createOrgSettingsRoutes>;
