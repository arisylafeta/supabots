import { type Context, Hono } from "hono";
import type { BotAccessCheck } from "../agents/profile-policy";
import type { AppVariables } from "../auth/guards";
import { BROKERED_PROFILE, type BrokerProvider, toolkitOfFor } from "./access";
import type { AccountModeSwitch } from "./account-mode";
import type { ComposioBroker } from "./broker";
import type {
  PluginConnectOptions,
  PluginRouteContext,
} from "./route-groups/context";
import type { SharedUseStore } from "./shared-use-store";
import type { PluginStore } from "./store";

export interface DirectPluginDeps {
  readonly store: PluginStore;
  readonly canUseBot: BotAccessCheck;
  readonly connect?: PluginConnectOptions;
  readonly composio?: {
    readonly broker: ComposioBroker;
    readonly provider: BrokerProvider;
  };
  readonly shared?: {
    readonly modes: AccountModeSwitch;
    readonly use: SharedUseStore;
  };
}

export type DirectErrorStatus = 400 | 403 | 404 | 409 | 413 | 429 | 502 | 503;
export type DirectFailure = {
  ok: false;
  status: DirectErrorStatus;
  error: string;
  code?: string;
  extra?: Record<string, unknown>;
};
export type DirectOutcome<T> =
  | { ok: true; data: T; status?: 200 | 201 | 204 }
  | DirectFailure;

export const pluginFail = (
  status: DirectErrorStatus,
  error: string,
  extra?: { code?: string; extra?: Record<string, unknown> },
): DirectFailure => ({ ok: false, status, error, ...extra });

export const adminDenied = (error = "Only an admin can do this.") =>
  pluginFail(403, error, { code: "admin_only" });

export const errJson = (error: string, status: number) =>
  Response.json({ error }, { status });

export function sendDirectOutcome<T>(
  context: Context,
  outcome: DirectOutcome<T>,
  okOverride?: Record<string, unknown>,
) {
  if (!outcome.ok)
    return context.json(
      {
        error: outcome.error,
        ...(outcome.code ? { code: outcome.code } : {}),
        ...(outcome.extra ?? {}),
      },
      outcome.status,
    );
  return context.json(
    okOverride ?? outcome.data,
    outcome.status === 201 ? 201 : 200,
  );
}

export function buildPluginContext(deps: DirectPluginDeps): PluginRouteContext {
  const { store, canUseBot, connect, composio, shared } = deps;
  const activeProvider: BrokerProvider =
    store.brokerProvider ?? composio?.provider ?? "composio";
  const skillActor = (context: { var: AppVariables }) => ({
    id: context.var.actor.id,
    isAdmin: context.var.actor.role === "admin",
  });
  return {
    routes: new Hono<{ Variables: AppVariables }>(),
    store,
    requireUser: async (_c, next) => next(),
    canUseBot,
    connect,
    composio,
    shared,
    activeProvider,
    activeVendor: BROKERED_PROFILE[activeProvider].vendor,
    appOfUrl: (url: string) => toolkitOfFor(activeProvider, url),
    actorEmail: (c: { var: AppVariables }) => c.var.actor?.email ?? "unknown",
    skillActor,
    skillRefusal: async (context: { var: AppVariables }, slug: string) => {
      const actor = skillActor(context);
      if (actor.isAdmin) return null;
      const owner = await store.skillOwner(slug);
      if (owner === undefined) return null;
      return owner === null
        ? `${slug} belongs to everyone. Only an admin can change it.`
        : owner === actor.id
          ? null
          : `${slug} is somebody else's skill.`;
    },
  };
}
