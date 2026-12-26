import type { AuditReader } from "../../audit/events";
import type { AuditStore } from "../../audit/sink";
import type { ComputerGateway } from "../../computer/gateway";
import {
  DEFAULT_ACTION_POLICY,
  type PolicyStore,
} from "../../computer/policy-store";
import {
  replayComputerPolicy,
  saveComputerPolicy,
} from "../../computer/routes-admin";
import * as O from "../org";

const route = O.tagOp("Boundaries");
const mapPolicy = (p: {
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

export interface BoundariesRouteDeps {
  computerGateway?: ComputerGateway;
  computerPolicy?: PolicyStore;
  auditStore?: AuditStore;
  auditReader?: AuditReader;
}

/** Org-scoped Computer Boundaries (Action Policy) routes (4 chained routes). */
export function createBoundariesRoutes(deps: BoundariesRouteDeps) {
  const policyStore = deps.computerPolicy;
  const noComputers = (c: Parameters<typeof O.unavail>[0]) =>
    O.unavail(
      c,
      "Boundaries need a computer, and this server has none set up.",
      "computers_unavailable",
    );

  return O.orgFactory
    .createApp()
    .get(
      "/boundaries",
      route("getBoundaries"),
      O.adminOnly("Only an admin can read the boundaries."),
      (c) =>
        c.json(
          mapPolicy(
            policyStore && deps.computerGateway
              ? policyStore.get()
              : { ...DEFAULT_ACTION_POLICY },
          ),
          200,
        ),
    )
    .put(
      "/boundaries",
      route("replaceBoundaries"),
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
          ? c.json(mapPolicy(res.policy), 200)
          : O.problem(
              c,
              res.status,
              res.error,
              "rule" in res ? { extra: { rule: res.rule } } : {},
            );
      },
    )
    .post(
      "/boundaries/translate",
      route("translateBoundary"),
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
      route("replayBoundaries"),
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
        return res.ok
          ? c.json(res.report, 200)
          : O.problem(
              c,
              res.status,
              res.error,
              "rule" in res ? { extra: { rule: res.rule } } : {},
            );
      },
    );
}

export type BoundariesRoutes = ReturnType<typeof createBoundariesRoutes>;
