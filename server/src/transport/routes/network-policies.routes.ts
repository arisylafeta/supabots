import { z } from "zod";
import {
  deleteEnterpriseNetworkPolicy,
  readEnterpriseOverview,
  saveEnterpriseNetworkPolicy,
} from "../../admin/enterprise-service";
import * as O from "../org";

const route = O.tagOp("Network policies");

const networkPutSchema = z.strictObject({
  mode: z.enum(["allow_all", "defaults_plus_allowlist", "allowlist_only"]),
  rules: z.array(z.unknown()).max(5_000),
  locked: z.boolean().default(false),
  authoring: z
    .strictObject({
      source: z.literal("english"),
      text: z.string().trim().min(1).max(2_000),
    })
    .optional(),
});

const mapPolicy = (r: {
  scopeKind: string;
  scopeId: string;
  mode: string;
  rules: unknown[];
  locked: boolean;
  updatedBy: string | null;
  updatedAt: string;
}) => ({
  id:
    r.scopeKind === "organization"
      ? "organization"
      : `${r.scopeKind}:${r.scopeId}`,
  scopeKind: r.scopeKind,
  scopeId: r.scopeId ?? "",
  mode: r.mode,
  rules: r.rules ?? [],
  locked: Boolean(r.locked),
  updatedBy: r.updatedBy ?? null,
  updatedAt: r.updatedAt,
});

function parsePolicyId(
  id: string,
): { scopeKind: "organization" | "group" | "team"; scopeId: string } | null {
  if (id === "organization") return { scopeKind: "organization", scopeId: "" };
  const m = /^(group|team):(.+)$/.exec(id);
  return m?.[1] && m[2]?.trim()
    ? { scopeKind: m[1] as "group" | "team", scopeId: m[2] }
    : null;
}

const NL_GONE = "Network allowlist translation and replay have been removed.";

/** Org-scoped Network Egress Policies routes (5 chained routes). */
export function createNetworkPoliciesRoutes() {
  const noAdmin = (c: Parameters<typeof O.unavail>[0]) =>
    O.unavail(
      c,
      "Admin settings aren't available on this server.",
      "admin_settings_unavailable",
    );

  return O.orgFactory
    .createApp()
    .get(
      "/network-policies",
      route("listNetworkPolicies"),
      O.adminOnly("Only an admin can read the network policies."),
      async (c) => {
        const ov = await readEnterpriseOverview();
        const rows = ov.ok ? [...ov.data.network] : [];
        rows.sort((a, b) =>
          a.scopeKind === b.scopeKind
            ? a.scopeId.localeCompare(b.scopeId)
            : a.scopeKind === "organization"
              ? -1
              : 1,
        );
        return c.json(
          { networkPolicies: rows.map(mapPolicy), nextCursor: null },
          200,
        );
      },
    )
    .post(
      "/network-policies/translate",
      route("translateNetworkPolicy"),
      O.adminOnly("Only an admin can describe a network policy."),
      (c) => O.problem(c, 410, NL_GONE),
    )
    .post(
      "/network-policies/replay",
      route("replayNetworkPolicy"),
      O.adminOnly("Only an admin can replay a network policy."),
      (c) => O.problem(c, 410, NL_GONE),
    )
    .put(
      "/network-policies/:networkPolicyId",
      route("replaceNetworkPolicy"),
      O.adminOnly("Only an admin can set a network policy."),
      async (c) => {
        const scope = parsePolicyId(c.req.param("networkPolicyId"));
        if (!scope) {
          return O.problem(
            c,
            400,
            "Name the organization, a group or a team.",
            "invalid_network_policy_id",
          );
        }
        if (scope.scopeKind === "team") {
          return O.problem(
            c,
            400,
            "Teams aren't available on this server.",
            "teams_unavailable",
          );
        }
        const parsed = networkPutSchema.safeParse(await O.readJsonObject(c));
        if (!parsed.success) {
          return O.problem(
            c,
            400,
            parsed.error.issues[0]?.path[0] === "authoring"
              ? 'authoring must be { source: "english", text } with text of at most 2000 characters.'
              : (parsed.error.issues[0]?.message ?? "Invalid policy."),
          );
        }
        const saved = await saveEnterpriseNetworkPolicy(c.var.actor, {
          scopeKind: scope.scopeKind,
          scopeId: scope.scopeId,
          ...parsed.data,
        });
        if (!saved.ok)
          return O.problem(c, saved.status, saved.detail, { code: saved.code });
        const ov = await readEnterpriseOverview();
        const row = ov.ok
          ? ov.data.network.find(
              (x) =>
                x.scopeKind === scope.scopeKind && x.scopeId === scope.scopeId,
            )
          : undefined;
        return row ? c.json(mapPolicy(row), 200) : noAdmin(c);
      },
    )
    .delete(
      "/network-policies/:networkPolicyId",
      route("deleteNetworkPolicy", 204),
      O.adminOnly("Only an admin can remove a network policy."),
      async (c) => {
        const scope = parsePolicyId(c.req.param("networkPolicyId"));
        if (!scope || scope.scopeKind === "team") {
          return O.problem(
            c,
            404,
            "There is no such network policy.",
            "network_policy_not_found",
          );
        }
        const res = await deleteEnterpriseNetworkPolicy(
          c.var.actor,
          scope.scopeKind,
          scope.scopeId,
        );
        if (!res.ok)
          return O.problem(c, res.status, res.detail, { code: res.code });
        return res.data.removed
          ? c.body(null, 204)
          : O.problem(
              c,
              404,
              "There is no such network policy.",
              "network_policy_not_found",
            );
      },
    );
}

export type NetworkPoliciesRoutes = ReturnType<
  typeof createNetworkPoliciesRoutes
>;
