import { z } from "zod";
import {
  CAPABILITIES,
  CAPABILITY_LABELS,
  type Capability,
  DEFAULT_CAPABILITIES,
  isCapability,
} from "../../admin/capabilities";
import type { AuthenticatedActor } from "../../auth/types";
import * as O from "../org";
import * as S from "../schemas";

const r = O.tagOp("Capabilities");
const C = "/capabilities";
const P = "/people/:personId";

export interface CapabilityRowPort {
  readonly capability: string;
  readonly title: string;
  readonly description: string;
  readonly default: boolean;
  readonly organization: boolean | null;
  readonly roles: Record<string, boolean>;
  readonly groups: Record<string, boolean>;
}
export interface CapabilityScopeChangePort {
  readonly scopeKind: "organization" | "role" | "group";
  readonly scopeId: string;
  readonly capability: string;
  readonly allowed: boolean | null;
}

export interface CapabilitiesEnterprisePort {
  hasControls(): boolean;
  readOverview(): Promise<
    O.ServiceResultLike<{ readonly capabilities: readonly CapabilityRowPort[] }>
  >;
  batchSetCapabilities(
    actor: AuthenticatedActor,
    changes: readonly CapabilityScopeChangePort[],
  ): Promise<
    O.ServiceResultLike<{
      readonly saved: readonly CapabilityScopeChangePort[];
    }>
  >;
  readCallerCapabilities(
    actorId: string,
  ): Promise<{ capabilities: Record<string, boolean>; enforced: boolean }>;
  stopMemberComputers(
    actor: AuthenticatedActor,
    userId: string,
  ): Promise<O.ServiceResultLike<{ stopped: string[]; failed: unknown[] }>>;
}

const toV2Role = (v: string) => (v === "user" ? "member" : v);
const toV1Role = (v: string) => (v === "member" ? "user" : v);
const defaultRows = () =>
  CAPABILITIES.map((capability) => ({
    capability,
    ...CAPABILITY_LABELS[capability],
    default: DEFAULT_CAPABILITIES[capability],
    organization: null as boolean | null,
    roles: {} as Record<string, boolean>,
    groups: {} as Record<string, boolean>,
  }));

const mapRow = (
  row: CapabilityRowPort & { teams?: Record<string, boolean> },
) => ({
  id: row.capability as Capability,
  title: row.title,
  description: row.description,
  default: row.default,
  organization: row.organization ?? null,
  roles: Object.fromEntries(
    Object.entries(row.roles ?? {}).map(([k, a]) => [toV2Role(k), a]),
  ) as { owner?: boolean; admin?: boolean; member?: boolean },
  groups: row.groups ?? {},
  ...(row.teams !== undefined ? { teams: row.teams } : {}),
});

const mapChange = (c: CapabilityScopeChangePort) =>
  c.scopeKind === "role"
    ? { ...c, scopeId: toV2Role(c.scopeId) }
    : c.scopeKind === "organization"
      ? { scopeKind: c.scopeKind, capability: c.capability, allowed: c.allowed }
      : c;

const BAD_CHANGE = "Name a capability, a scope and true, false or null.";
const NL_GONE = "Natural-language capability drafting has been removed.";

/** Org-scoped Capabilities & Member Computer Stop routes (7 chained routes). */
export function createCapabilitiesRoutes(
  enterprise: CapabilitiesEnterprisePort,
) {
  const noAdmin = (c: O.OrgContext) =>
    O.unavail(
      c,
      "Admin settings aren't available on this server.",
      "admin_settings_unavailable",
    );
  const notFound = (c: O.OrgContext) =>
    O.notFound(
      c,
      "There is no such permission switch.",
      "capability_not_found",
    );

  return O.orgFactory
    .createApp()
    .get(
      C,
      r.list("listCapabilities", "capabilities", S.capabilitySchema),
      O.adminOnly("Only an admin can read the permission switches."),
      async (c) => {
        const ov = await enterprise.readOverview();
        const rows = ov.ok ? ov.data.capabilities : defaultRows();
        const capabilities = rows
          .filter((x) => isCapability(x.capability))
          .map(mapRow);
        return O.page(c, "capabilities", capabilities);
      },
    )
    .patch(
      `${C}/:capabilityId`,
      r("updateCapability", S.updateCapabilityInputSchema, S.capabilitySchema),
      O.adminOnly("Only an admin can change a permission switch."),
      async (c) => {
        const capability = c.req.param("capabilityId");
        if (!isCapability(capability)) return notFound(c);
        const body = await O.readJsonObject(c);
        if (!body)
          return O.badRequest(c, "Send the levels to change.", "invalid_body");
        if (
          body.teams &&
          typeof body.teams === "object" &&
          Object.keys(body.teams as Record<string, unknown>).length > 0
        )
          return O.badRequest(
            c,
            "Teams aren't available on this server.",
            "teams_unavailable",
          );
        const changes: CapabilityScopeChangePort[] = [];
        const addEntries = (
          scopeKind: "role" | "group",
          rec: unknown,
          mapId: (id: string) => string = (id) => id,
        ) => {
          if (!rec || typeof rec !== "object") return;
          for (const [k, allowed] of Object.entries(
            rec as Record<string, boolean | null | undefined>,
          )) {
            if (allowed !== undefined)
              changes.push({
                scopeKind,
                scopeId: mapId(k),
                capability,
                allowed,
              });
          }
        };
        if (body.organization !== undefined)
          changes.push({
            scopeKind: "organization",
            scopeId: "",
            capability,
            allowed: body.organization as boolean | null,
          });
        addEntries("role", body.roles, toV1Role);
        addEntries("group", body.groups);
        if (changes.length > 0) {
          const saved = await enterprise.batchSetCapabilities(
            c.var.actor,
            changes,
          );
          if (!saved.ok) return O.replyOutcome(c, saved);
        }
        const ov = await enterprise.readOverview();
        if (!ov.ok) return noAdmin(c);
        const row = ov.data.capabilities.find(
          (x) => x.capability === capability,
        );
        return row ? c.json(mapRow(row), 200) : notFound(c);
      },
    )
    .post(
      `${C}/batch-update`,
      r(
        "batchUpdateCapabilities",
        S.batchCapabilitiesInputSchema,
        z.object({ saved: z.array(S.rec) }),
      ),
      O.adminOnly("Only an admin can change the permission switches."),
      async (c) => {
        if (!enterprise.hasControls()) return noAdmin(c);
        const body = await O.readJsonObject(c);
        if (!Array.isArray(body?.changes)) return O.badRequest(c, BAD_CHANGE);
        const changes: CapabilityScopeChangePort[] = [];
        for (const entry of body.changes) {
          if (!entry || typeof entry !== "object")
            return O.badRequest(c, BAD_CHANGE);
          const rec = entry as Record<string, unknown>;
          const sk = rec.scopeKind;
          if (sk !== "organization" && sk !== "role" && sk !== "group")
            return O.badRequest(c, BAD_CHANGE);
          const rawId =
            typeof rec.scopeId === "string" ? rec.scopeId.trim() : "";
          changes.push({
            scopeKind: sk,
            scopeId: sk === "role" ? toV1Role(rawId) : rawId,
            capability: String(rec.capability ?? ""),
            allowed:
              rec.allowed === null || typeof rec.allowed === "boolean"
                ? rec.allowed
                : null,
          });
        }
        return O.replyOutcome(
          c,
          await enterprise.batchSetCapabilities(c.var.actor, changes),
          (d) => ({ saved: d.saved.map(mapChange) }),
        );
      },
    )
    .post(
      `${C}/translate`,
      r("translateCapabilityChanges", z.object({ text: S.s }), S.rec),
      O.adminOnly("Only an admin can describe permission changes."),
      (c) => O.problem(c, 410, NL_GONE),
    )
    .post(
      `${C}/preview`,
      r("previewCapabilityChanges", S.batchCapabilitiesInputSchema, S.rec),
      O.adminOnly("Only an admin can preview permission changes."),
      (c) => O.problem(c, 410, NL_GONE),
    )
    .get(
      `${P}/capabilities`,
      r("getPersonCapabilities", S.callerCapabilitiesSchema),
      async (c) => {
        const res = O.resolvePersonId(c, c.req.param("personId"));
        if (!res.ok) return res.response;
        if (res.personId !== c.var.actor.id) {
          const denied = O.requireOrgAdmin(
            c,
            "You can only read your own permissions.",
          );
          return (
            denied ??
            O.notAvailable(
              c,
              "Reading another member's permissions isn't available on this server.",
            )
          );
        }
        return c.json(
          await enterprise.readCallerCapabilities(c.var.actor.id),
          200,
        );
      },
    )
    .post(
      `${P}/stop-computers`,
      r(
        "stopPersonComputers",
        z.object({ stopped: S.sa, failed: z.array(z.unknown()) }),
      ),
      O.adminOnly("Only an admin can stop a member's computers."),
      async (c) => {
        const res = O.resolvePersonId(c, c.req.param("personId"));
        if (!res.ok) return res.response;
        const out = await enterprise.stopMemberComputers(
          c.var.actor,
          res.personId,
        );
        return O.replyOutcome(c, out);
      },
    );
}

export type CapabilitiesRoutes = ReturnType<typeof createCapabilitiesRoutes>;
