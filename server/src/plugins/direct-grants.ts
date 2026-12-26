import { z } from "zod";
import type { AppVariables } from "../auth/guards";
import {
  buildPluginContext,
  type DirectOutcome,
  type DirectPluginDeps,
} from "./direct-context";
import { approveOwnersSharedUse } from "./owner-grants";
import {
  asGrantKind,
  createGrantRefusalHelpers,
  sharedGrantApproval,
} from "./route-groups/grants-policy";

const refList = z.array(z.string().trim().min(1).max(300)).max(2000);
const batchChangeSchema = z.strictObject({
  add: refList,
  remove: refList,
  authoring: z
    .strictObject({
      source: z.literal("english"),
      text: z.string().trim().min(1).max(2000),
    })
    .optional(),
  approval: z.unknown().optional(),
});

export function createDirectPluginGrantsService(deps: DirectPluginDeps) {
  const ctx = buildPluginContext(deps);
  const { store, canUseBot, shared, actorEmail, skillActor } = ctx;
  const { enablementRefusal, revokeRefusal } = createGrantRefusalHelpers(ctx);
  const fail = (
    status: 400 | 403 | 404,
    error: string,
    extra?: Record<string, unknown>,
  ): DirectOutcome<never> => ({
    ok: false,
    status,
    error,
    ...(extra ? { extra } : {}),
  });

  async function resolveAndApplyShared(
    actor: AppVariables["actor"],
    asOwner: boolean,
    ref: string,
    appId: string,
    agentId: string,
    rawApproval: unknown,
    afterGrant: () => Promise<void>,
  ): Promise<DirectOutcome<null>> {
    const decided = !asOwner
      ? await sharedGrantApproval({ store, shared }, ref, agentId, rawApproval)
      : null;
    if (decided === "unreadable")
      return fail(400, "That approval is not one this deployment can read.");
    await afterGrant();
    if (decided?.approval && shared)
      await shared.use.setApproval({
        botId: agentId,
        serverId: decided.appId,
        approval: decided.approval,
        by: actor.id,
      });
    if (asOwner && shared)
      await approveOwnersSharedUse(store, shared.use, {
        botId: agentId,
        serverId: appId,
        ownerId: actor.id,
      });
    return { ok: true, data: null };
  }

  return {
    async listForBot(actor: AppVariables["actor"], botId: string) {
      if (!(await canUseBot(actor, botId)))
        return {
          ok: false as const,
          status: 404 as const,
          error: "There is no such Bot.",
        };
      return { ok: true as const, data: await store.listForAgent(botId) };
    },

    async grantOne(
      actor: AppVariables["actor"],
      input: { kind: string; ref: string; agentId: string; approval?: unknown },
    ): Promise<DirectOutcome<{ ok: true }>> {
      const kind = asGrantKind(input.kind);
      const grantRef = input.ref.trim();
      const grantAgentId = input.agentId.trim();
      if (!kind || !grantRef || !grantAgentId)
        return fail(400, "A kind, a ref and a Bot are required.");
      const actorCtx = { var: { actor } };
      const refusal = await enablementRefusal(
        actorCtx,
        kind,
        grantRef,
        grantAgentId,
        "grant",
      );
      if (refusal) return fail(403, refusal);
      const asOwner = kind === "mcp" && !skillActor(actorCtx).isAdmin;
      const grant = () =>
        store.grant(
          kind,
          grantRef,
          grantAgentId,
          actorEmail(actorCtx),
          asOwner ? "owner" : "admin",
        );
      if (kind !== "mcp") {
        await grant();
        return { ok: true, data: { ok: true } };
      }
      const applied = await resolveAndApplyShared(
        actor,
        asOwner,
        grantRef,
        grantRef.split("/")[0] ?? "",
        grantAgentId,
        input.approval,
        grant,
      );
      return applied.ok ? { ok: true, data: { ok: true } } : applied;
    },

    async revokeOne(
      actor: AppVariables["actor"],
      input: { kind: string; ref: string; agentId: string },
    ): Promise<DirectOutcome<null>> {
      const kind = asGrantKind(input.kind);
      const trimmedRef = input.ref.trim();
      const trimmedAgentId = input.agentId.trim();
      if (!kind || !trimmedRef || !trimmedAgentId)
        return fail(400, "A kind, a ref and a Bot are required.");
      const actorCtx = { var: { actor } };
      const refusal = await revokeRefusal(
        actorCtx,
        kind,
        trimmedRef,
        trimmedAgentId,
      );
      if (refusal) return fail(403, refusal);
      const by = actorEmail(actorCtx);
      if (kind === "mcp" && !skillActor(actorCtx).isAdmin)
        await store.revokeOwnerGrant(trimmedRef, trimmedAgentId, by);
      else await store.revoke(kind, trimmedRef, trimmedAgentId, by);
      return { ok: true, status: 204, data: null };
    },

    async batchUpdate(
      actor: AppVariables["actor"],
      agentId: string,
      app: string,
      rawBody: unknown,
    ): Promise<DirectOutcome<{ added: string[]; removed: string[] }>> {
      const parsed = batchChangeSchema.safeParse(rawBody);
      if (!parsed.success)
        return fail(
          400,
          "Send the actions to turn on and off as add and remove, each a list of refs.",
        );
      const add = [...new Set(parsed.data.add)];
      const remove = [...new Set(parsed.data.remove)];
      if (add.length + remove.length === 0)
        return fail(400, "There's nothing to change.");
      const foreign = [...add, ...remove].find(
        (ref) => !ref.startsWith(`${app}/`),
      );
      if (foreign)
        return fail(400, `${foreign} isn't one of ${app}'s actions.`);
      if (add.some((ref) => remove.includes(ref)))
        return fail(400, "An action can't be turned on and off in one change.");
      const actorCtx = { var: { actor } };
      const problems: { ref: string; error: string }[] = [];
      for (const ref of add) {
        const r = await enablementRefusal(
          actorCtx,
          "mcp",
          ref,
          agentId,
          "grant",
        );
        if (r) problems.push({ ref, error: r });
      }
      for (const ref of remove) {
        const r = await revokeRefusal(actorCtx, "mcp", ref, agentId);
        if (r) problems.push({ ref, error: r });
      }
      if (problems.length > 0)
        return fail(403, problems[0]?.error ?? "", { problems });
      if (add.length > 0) {
        const offered = new Set((await store.appTools(app)).map((t) => t.ref));
        const unknown = add.filter((ref) => !offered.has(ref));
        if (unknown.length > 0)
          return fail(
            400,
            `${unknown.join(", ")} ${unknown.length === 1 ? "isn't an action" : "aren't actions"} this app offers now.`,
            {
              problems: unknown.map((ref) => ({
                ref,
                error: `${ref} isn't an action this app offers now.`,
              })),
            },
          );
      }
      const asOwner = !skillActor(actorCtx).isAdmin;
      const by = actorEmail(actorCtx);
      const first = add[0];
      if (first) {
        const applied = await resolveAndApplyShared(
          actor,
          asOwner,
          first,
          app,
          agentId,
          parsed.data.approval,
          async () => {
            for (const ref of add)
              await store.grant(
                "mcp",
                ref,
                agentId,
                by,
                asOwner ? "owner" : "admin",
              );
          },
        );
        if (!applied.ok) return applied;
      }
      for (const ref of remove) {
        if (asOwner) await store.revokeOwnerGrant(ref, agentId, by);
        else await store.revoke("mcp", ref, agentId, by);
      }
      await store.recordGrantsChanged({
        app,
        agentId,
        by,
        actorUserId: actor.id,
        added: add,
        removed: remove,
        ...(parsed.data.authoring ? { authoring: parsed.data.authoring } : {}),
      });
      return { ok: true, data: { added: add, removed: remove } };
    },
  };
}
