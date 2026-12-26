import { z } from "zod";
import {
  deleteEnterpriseNetworkPolicy,
  readEnterpriseOverview,
  saveEnterpriseNetworkPolicy,
} from "../../admin/enterprise-service";
import { DEFAULT_ACTION_POLICY } from "../../computer/policy-store";
import {
  replayComputerPolicy,
  saveComputerPolicy,
} from "../../computer/routes-admin";
import type { TransportDeps } from "../deps";
import * as O from "../org";
import * as S from "../schemas";

const rNet = O.tagOp("Network policies");
const rBnd = O.tagOp("Boundaries");
const NL_GONE = "Network allowlist translation and replay have been removed.";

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

const mapNetPolicy = (r: {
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

const mapBoundary = (p: {
  mode?: unknown;
  deny?: unknown;
  allow?: unknown;
  labels?: unknown;
}) => ({
  mode: p.mode ?? "enforce",
  deny: p.deny ?? [],
  allow: p.allow ?? [],
  labels: p.labels ?? {},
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

/** Org-scoped Network Egress Policies & Computer Boundaries routes (9 chained routes). */
export function createNetworkPoliciesRoutes(deps: TransportDeps) {
  const policyStore = deps.computerPolicy;
  const noAdmin = (c: O.OrgContext) =>
    O.unavail(
      c,
      "Admin settings aren't available on this server.",
      "admin_settings_unavailable",
    );
  const noComputers = (c: O.OrgContext) =>
    O.unavail(
      c,
      "Boundaries need a computer, and this server has none set up.",
      "computers_unavailable",
    );
  const boundaryErr = (
    c: O.OrgContext,
    res: { status: O.ProblemStatusCode; error: string; rule?: unknown },
  ) =>
    O.problem(
      c,
      res.status,
      res.error,
      "rule" in res ? { extra: { rule: res.rule } } : {},
    );

  return O.orgFactory
    .createApp()
    .get(
      "/network-policies",
      rNet.list(
        "listNetworkPolicies",
        "networkPolicies",
        S.networkPolicySchema,
      ),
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
        return O.page(c, "networkPolicies", rows.map(mapNetPolicy));
      },
    )
    .post(
      "/network-policies/translate",
      rNet("translateNetworkPolicy", z.object({ text: S.s }), S.rec),
      O.adminOnly("Only an admin can describe a network policy."),
      (c) => O.problem(c, 410, NL_GONE),
    )
    .post(
      "/network-policies/replay",
      rNet("replayNetworkPolicy", networkPutSchema, S.rec),
      O.adminOnly("Only an admin can replay a network policy."),
      (c) => O.problem(c, 410, NL_GONE),
    )
    .put(
      "/network-policies/:networkPolicyId",
      rNet("replaceNetworkPolicy", networkPutSchema, S.networkPolicySchema),
      O.adminOnly("Only an admin can set a network policy."),
      async (c) => {
        const scope = parsePolicyId(c.req.param("networkPolicyId"));
        if (!scope)
          return O.badRequest(
            c,
            "Name the organization, a group or a team.",
            "invalid_network_policy_id",
          );
        if (scope.scopeKind === "team")
          return O.badRequest(
            c,
            "Teams aren't available on this server.",
            "teams_unavailable",
          );
        const parsed = networkPutSchema.safeParse(await O.readJsonObject(c));
        if (!parsed.success)
          return O.problem(
            c,
            400,
            parsed.error.issues[0]?.path[0] === "authoring"
              ? 'authoring must be { source: "english", text } with text of at most 2000 characters.'
              : (parsed.error.issues[0]?.message ?? "Invalid policy."),
          );
        const saved = await saveEnterpriseNetworkPolicy(c.var.actor, {
          scopeKind: scope.scopeKind,
          scopeId: scope.scopeId,
          ...parsed.data,
        });
        if (!saved.ok) return O.replyOutcome(c, saved);
        const ov = await readEnterpriseOverview();
        const row = ov.ok
          ? ov.data.network.find(
              (x) =>
                x.scopeKind === scope.scopeKind && x.scopeId === scope.scopeId,
            )
          : undefined;
        return row ? c.json(mapNetPolicy(row), 200) : noAdmin(c);
      },
    )
    .delete(
      "/network-policies/:networkPolicyId",
      rNet("deleteNetworkPolicy", 204),
      O.adminOnly("Only an admin can remove a network policy."),
      async (c) => {
        const scope = parsePolicyId(c.req.param("networkPolicyId"));
        if (!scope || scope.scopeKind === "team")
          return O.notFound(
            c,
            "There is no such network policy.",
            "network_policy_not_found",
          );
        const res = await deleteEnterpriseNetworkPolicy(
          c.var.actor,
          scope.scopeKind,
          scope.scopeId,
        );
        if (!res.ok) return O.replyOutcome(c, res);
        return res.data.removed
          ? c.body(null, 204)
          : O.notFound(
              c,
              "There is no such network policy.",
              "network_policy_not_found",
            );
      },
    )
    .get(
      "/boundaries",
      rBnd("getBoundaries"),
      O.adminOnly("Only an admin can read the boundaries."),
      (c) =>
        c.json(
          mapBoundary(
            policyStore && deps.computerGateway
              ? policyStore.get()
              : { ...DEFAULT_ACTION_POLICY },
          ),
          200,
        ),
    )
    .put(
      "/boundaries",
      rBnd("replaceBoundaries"),
      O.adminOnly("Only an admin can change the boundaries."),
      async (c) => {
        if (!policyStore || !deps.computerGateway) return noComputers(c);
        const res = await saveComputerPolicy(
          policyStore,
          deps.auditStore,
          c.var.actor,
          await O.readJsonObject(c),
        );
        return res.ok
          ? c.json(mapBoundary(res.policy), 200)
          : boundaryErr(c, res);
      },
    )
    .post(
      "/boundaries/translate",
      rBnd("translateBoundary"),
      O.adminOnly("Only an admin can describe a boundary."),
      (c) =>
        O.problem(
          c,
          410,
          "Natural-language policy translation has been removed.",
        ),
    )
    .post(
      "/boundaries/replay",
      rBnd("replayBoundaries"),
      O.adminOnly("Only an admin can replay boundaries."),
      async (c) => {
        if (!policyStore || !deps.computerGateway) return noComputers(c);
        const body = await O.readJsonObject(c);
        const res = await replayComputerPolicy(
          policyStore,
          deps.auditReader,
          body?.boundaries,
          body?.limit,
        );
        return res.ok ? c.json(res.report, 200) : boundaryErr(c, res);
      },
    );
}

export type NetworkPoliciesRoutes = ReturnType<
  typeof createNetworkPoliciesRoutes
>;
