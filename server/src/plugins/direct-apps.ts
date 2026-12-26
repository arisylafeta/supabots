import type { AppVariables } from "../auth/guards";
import { reasonWithoutStatement } from "../db/query-failure";
import { BROKERED_PROFILE } from "./access";
import { type BrokerApp, brokerSentence, schemeKind } from "./broker";
import {
  CATALOGUE,
  catalogueEntry,
  offeredHere,
  summaryFor,
} from "./catalogue";
import { vendorSentence } from "./composio";
import {
  adminDenied,
  buildPluginContext,
  type DirectOutcome,
  type DirectPluginDeps,
  pluginFail,
} from "./direct-context";
import { redirectUriFor } from "./oauth";
import { ALWAYS_ON_REFUSAL, isAlwaysOn } from "./personal-defaults";
import {
  enableComposioApp,
  listComposioDirectoryApps,
} from "./route-groups/composio-apps";
import { brokerRefusal } from "./route-groups/context";
import { asAccountMode } from "./shared-accounts";
import { asSharedUseApproval, type SharedUseApproval } from "./shared-use";
import {
  CatalogueEntryUnknownError,
  CustomServerRefusedError,
  deploymentFaultSentence,
  isDeploymentFault,
  type ServerRecord,
} from "./store";

export function createDirectPluginAppsService(deps: DirectPluginDeps) {
  const {
    store,
    connect,
    composio,
    shared,
    activeProvider,
    activeVendor,
    appOfUrl,
    actorEmail,
    skillActor,
  } = buildPluginContext(deps);

  const mapCatalogErr = (error: unknown): DirectOutcome<never> => {
    if (
      error instanceof CatalogueEntryUnknownError ||
      error instanceof CustomServerRefusedError
    )
      return pluginFail(400, error.message);
    if (isDeploymentFault(error))
      return pluginFail(409, deploymentFaultSentence(error));
    throw error;
  };
  const optNonEmpty = (v: unknown) =>
    v === undefined
      ? { ok: true as const, value: undefined }
      : typeof v === "string" && v.trim()
        ? { ok: true as const, value: v.trim() }
        : { ok: false as const };

  return {
    async readPlugins(actor: AppVariables["actor"]) {
      const servers = await store.listServers();
      const added = new Set(servers.map((s) => s.id));
      const skills =
        typeof store.listSkills === "function"
          ? await store.listSkills(skillActor({ var: { actor } }))
          : [];
      return {
        catalogue: CATALOGUE.filter(
          (e) => offeredHere(e) || added.has(e.key),
        ).map((e) => ({
          key: e.key,
          title: e.title,
          vendor: e.vendor,
          summary: summaryFor(e),
          docsUrl: e.docsUrl,
          auth: e.auth.kind,
          perInstance: e.host === null,
          oneStep:
            e.host !== null &&
            (e.auth.kind === "none" ||
              e.auth.kind === "builtin" ||
              (e.auth.kind === "user-oauth" &&
                e.auth.clientRegistration === "dynamic")),
        })),
        botsMayCallBack: connect?.botsMayCallBack === true,
        composioConfigured: Boolean(composio),
        authorizesPerAction: Boolean(composio?.broker.authorizations),
        provider: activeProvider,
        servers,
        skills,
        redirectUri: connect?.publicUrl
          ? redirectUriFor(connect.publicUrl)
          : null,
      };
    },

    async listDirectoryApps(
      actor: AppVariables["actor"],
      search: string,
    ): Promise<
      DirectOutcome<{ apps: Array<BrokerApp & { enabled: boolean }> }>
    > {
      return actor.role !== "admin"
        ? adminDenied("Only an admin can browse the wider app directory.")
        : listComposioDirectoryApps(
            { store, composio, activeProvider, appOfUrl },
            search,
          );
    },

    async addCatalogueServer(
      actor: AppVariables["actor"],
      body: { key: string; instanceHost?: unknown; credentialId?: unknown },
    ): Promise<DirectOutcome<{ server: ServerRecord }>> {
      if (actor.role !== "admin") return adminDenied();
      const host = optNonEmpty(body.instanceHost);
      if (!host.ok)
        return pluginFail(400, "An instance host must be a non-empty string.");
      const cred = optNonEmpty(body.credentialId);
      if (!cred.ok)
        return pluginFail(400, "A credential id must be a non-empty string.");
      try {
        const server = await store.addServer({
          key: body.key,
          instanceHost: host.value,
          credentialId: cred.value,
          by: actorEmail({ var: { actor } }),
        });
        return { ok: true, status: 201, data: { server } };
      } catch (error) {
        return mapCatalogErr(error);
      }
    },

    async enableDirectoryServer(
      actor: AppVariables["actor"],
      slug: string,
    ): Promise<DirectOutcome<{ server: ServerRecord }>> {
      if (actor.role !== "admin") return adminDenied();
      const out = await enableComposioApp(
        { store, composio, activeProvider, activeVendor },
        slug,
        actorEmail({ var: { actor } }),
      );
      return out.ok
        ? { ok: true, status: 201, data: { server: out.server } }
        : pluginFail(out.status, out.error);
    },

    async removeServer(
      actor: AppVariables["actor"],
      serverId: string,
    ): Promise<DirectOutcome<null>> {
      if (actor.role !== "admin") return adminDenied();
      if (isAlwaysOn(serverId)) return pluginFail(403, ALWAYS_ON_REFUSAL);
      const wasShared =
        shared !== undefined &&
        (await store.serverAddress(serverId))?.accountMode === "shared";
      try {
        await store.removeServer(serverId, actorEmail({ var: { actor } }));
      } catch (error) {
        if (isDeploymentFault(error))
          return pluginFail(409, deploymentFaultSentence(error));
        if (brokerSentence(error) === null && vendorSentence(error) === null)
          console.error(
            JSON.stringify({
              type: "mcp-server-not-removed",
              server: serverId,
              error: reasonWithoutStatement(error),
            }),
          );
        const r = brokerRefusal(
          error,
          `Couldn't finish removing this app, and no reason was given. It's still here. Press Remove again. It's safe to repeat. Check ${BROKERED_PROFILE[activeProvider].envVar} if it keeps happening.`,
        );
        return pluginFail(r.status, r.error);
      }
      if (wasShared)
        await shared?.modes.forgetRule(serverId, actor.id).catch(() => {});
      return { ok: true, status: 204, data: null };
    },

    async refreshServer(
      actor: AppVariables["actor"],
      serverId: string,
    ): Promise<DirectOutcome<{ server: ServerRecord | undefined }>> {
      const isAdmin = actor.role === "admin";
      if (!isAdmin) {
        const isUserOAuth =
          catalogueEntry(serverId)?.auth.kind === "user-oauth" ||
          Boolean(await store.remoteSignIn?.(serverId));
        const connected =
          isUserOAuth &&
          typeof store.connectionsFor === "function" &&
          (await store.connectionsFor(actor.id)).some(
            (r) => r.serverId === serverId && !r.revoked,
          );
        if (!connected) return adminDenied();
      }
      try {
        await store.refreshTools(serverId, actor.id);
        const servers = await store.listServers();
        return {
          ok: true,
          data: { server: servers.find((s) => s.id === serverId) },
        };
      } catch (error) {
        if (error instanceof CatalogueEntryUnknownError)
          return pluginFail(404, error.message);
        if (isDeploymentFault(error))
          return pluginFail(
            isAdmin ? 409 : 502,
            isAdmin
              ? deploymentFaultSentence(error)
              : "Couldn't refresh tools for this app right now. Ask an admin to check the server.",
          );
        throw error;
      }
    },

    async switchAccountMode(
      actor: AppVariables["actor"],
      serverId: string,
      body: { mode?: unknown; approvals?: unknown; validateOnly?: unknown },
    ): Promise<DirectOutcome<unknown>> {
      if (actor.role !== "admin") return adminDenied();
      if (!shared)
        return pluginFail(
          503,
          "Shared accounts are not available on this deployment.",
        );
      const mode = asAccountMode(body.mode);
      if (!mode) return pluginFail(400, "Choose personal or shared.");
      const row = await store.serverAddress(serverId);
      if (!row || !appOfUrl(row.url))
        return pluginFail(400, "That app is not reached through a broker.");
      if (schemeKind(row.authScheme) === "none")
        return pluginFail(
          400,
          `${row.title} needs no account, so there is nothing to share.`,
        );
      const approvals: Record<string, SharedUseApproval> = {};
      if (body.approvals && typeof body.approvals === "object") {
        for (const [botId, value] of Object.entries(
          body.approvals as Record<string, unknown>,
        )) {
          const approval = asSharedUseApproval(value);
          if (!approval)
            return pluginFail(
              400,
              `The approval for ${botId} is not one this deployment can read.`,
            );
          approvals[botId] = approval;
        }
      }
      try {
        const result = await shared.modes.switchMode({
          serverId,
          mode,
          by: actor.id,
          confirm: body.validateOnly !== true,
          approvals,
        });
        if ("failures" in result)
          return pluginFail(
            502,
            result.failures.map((f) => f.error).join(" "),
            { extra: { ...result } },
          );
        return { ok: true, data: result };
      } catch (error) {
        const r = brokerRefusal(
          error,
          "The switch did not finish, and nothing was changed.",
        );
        return pluginFail(r.status, r.error);
      }
    },

    async registerOAuthClient(
      actor: AppVariables["actor"],
      serverId: string,
      body: { clientId?: unknown; clientSecret?: unknown },
    ): Promise<DirectOutcome<null>> {
      if (actor.role !== "admin") return adminDenied();
      if (
        typeof body.clientId !== "string" ||
        typeof body.clientSecret !== "string" ||
        !body.clientId.trim() ||
        !body.clientSecret.trim()
      )
        return pluginFail(
          400,
          "A client id and a client secret are both required.",
        );
      try {
        await store.registerOAuthClient({
          serverId,
          client: {
            clientId: body.clientId.trim(),
            clientSecret: body.clientSecret.trim(),
          },
          by: actorEmail({ var: { actor } }),
        });
        return { ok: true, status: 204, data: null };
      } catch (error) {
        return mapCatalogErr(error);
      }
    },
  };
}
