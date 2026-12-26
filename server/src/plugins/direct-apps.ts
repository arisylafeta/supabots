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
  buildPluginContext,
  type DirectOutcome,
  type DirectPluginDeps,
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
  const ctx = buildPluginContext(deps);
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
  } = ctx;
  const adminDenied = (error = "Only an admin can do this.") =>
    ({ ok: false, status: 403, code: "admin_only", error }) as const;
  const mapCatalogErr = (error: unknown): DirectOutcome<never> => {
    if (
      error instanceof CatalogueEntryUnknownError ||
      error instanceof CustomServerRefusedError
    )
      return { ok: false, status: 400, error: error.message };
    if (isDeploymentFault(error))
      return { ok: false, status: 409, error: deploymentFaultSentence(error) };
    throw error;
  };

  return {
    async readPlugins(actor: AppVariables["actor"]) {
      const servers = await store.listServers();
      const added = new Set(servers.map((server) => server.id));
      const skills =
        typeof store.listSkills === "function"
          ? await store.listSkills(skillActor({ var: { actor } }))
          : [];
      return {
        catalogue: CATALOGUE.filter(
          (entry) => offeredHere(entry) || added.has(entry.key),
        ).map((entry) => ({
          key: entry.key,
          title: entry.title,
          vendor: entry.vendor,
          summary: summaryFor(entry),
          docsUrl: entry.docsUrl,
          auth: entry.auth.kind,
          perInstance: entry.host === null,
          oneStep:
            entry.host !== null &&
            (entry.auth.kind === "none" ||
              entry.auth.kind === "builtin" ||
              (entry.auth.kind === "user-oauth" &&
                entry.auth.clientRegistration === "dynamic")),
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
      if (actor.role !== "admin")
        return adminDenied("Only an admin can browse the wider app directory.");
      return listComposioDirectoryApps(
        { store, composio, activeProvider, appOfUrl },
        search,
      );
    },

    async addCatalogueServer(
      actor: AppVariables["actor"],
      body: { key: string; instanceHost?: unknown; credentialId?: unknown },
    ): Promise<DirectOutcome<{ server: ServerRecord }>> {
      if (actor.role !== "admin") return adminDenied();
      if (
        body.instanceHost !== undefined &&
        (typeof body.instanceHost !== "string" || !body.instanceHost.trim())
      )
        return {
          ok: false,
          status: 400,
          error: "An instance host must be a non-empty string.",
        };
      if (
        body.credentialId !== undefined &&
        (typeof body.credentialId !== "string" || !body.credentialId.trim())
      )
        return {
          ok: false,
          status: 400,
          error: "A credential id must be a non-empty string.",
        };
      try {
        const server = await store.addServer({
          key: body.key,
          instanceHost:
            typeof body.instanceHost === "string"
              ? body.instanceHost.trim()
              : undefined,
          credentialId:
            typeof body.credentialId === "string"
              ? body.credentialId.trim()
              : undefined,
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
      const outcome = await enableComposioApp(
        { store, composio, activeProvider, activeVendor },
        slug,
        actorEmail({ var: { actor } }),
      );
      return outcome.ok
        ? { ok: true, status: 201, data: { server: outcome.server } }
        : { ok: false, status: outcome.status, error: outcome.error };
    },

    async removeServer(
      actor: AppVariables["actor"],
      serverId: string,
    ): Promise<DirectOutcome<null>> {
      if (actor.role !== "admin") return adminDenied();
      if (isAlwaysOn(serverId))
        return { ok: false, status: 403, error: ALWAYS_ON_REFUSAL };
      const wasShared =
        shared !== undefined &&
        (await store.serverAddress(serverId))?.accountMode === "shared";
      try {
        await store.removeServer(serverId, actorEmail({ var: { actor } }));
      } catch (error) {
        if (isDeploymentFault(error)) {
          return {
            ok: false,
            status: 409,
            error: deploymentFaultSentence(error),
          };
        }
        if (brokerSentence(error) === null && vendorSentence(error) === null) {
          console.error(
            JSON.stringify({
              type: "mcp-server-not-removed",
              server: serverId,
              error: reasonWithoutStatement(error),
            }),
          );
        }
        const refusal = brokerRefusal(
          error,
          `Couldn't finish removing this app, and no reason was given. It's still here. Press Remove again. It's safe to repeat. Check ${BROKERED_PROFILE[activeProvider].envVar} if it keeps happening.`,
        );
        return { ok: false, status: refusal.status, error: refusal.error };
      }
      if (wasShared) {
        await shared?.modes.forgetRule(serverId, actor.id).catch(() => {});
      }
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
            (row) => row.serverId === serverId && !row.revoked,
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
        if (error instanceof CatalogueEntryUnknownError) {
          return { ok: false, status: 404, error: error.message };
        }
        if (isDeploymentFault(error)) {
          return {
            ok: false,
            status: isAdmin ? 409 : 502,
            error: isAdmin
              ? deploymentFaultSentence(error)
              : "Couldn't refresh tools for this app right now. Ask an admin to check the server.",
          };
        }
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
        return {
          ok: false,
          status: 503,
          error: "Shared accounts are not available on this deployment.",
        };
      const mode = asAccountMode(body.mode);
      if (!mode)
        return { ok: false, status: 400, error: "Choose personal or shared." };
      const row = await store.serverAddress(serverId);
      if (!row || !appOfUrl(row.url)) {
        return {
          ok: false,
          status: 400,
          error: "That app is not reached through a broker.",
        };
      }
      if (schemeKind(row.authScheme) === "none") {
        return {
          ok: false,
          status: 400,
          error: `${row.title} needs no account, so there is nothing to share.`,
        };
      }
      const approvals: Record<string, SharedUseApproval> = {};
      if (body.approvals && typeof body.approvals === "object") {
        for (const [botId, value] of Object.entries(
          body.approvals as Record<string, unknown>,
        )) {
          const approval = asSharedUseApproval(value);
          if (!approval) {
            return {
              ok: false,
              status: 400,
              error: `The approval for ${botId} is not one this deployment can read.`,
            };
          }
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
        if ("failures" in result) {
          return {
            ok: false,
            status: 502,
            error: result.failures.map((f) => f.error).join(" "),
            extra: result as Record<string, unknown>,
          };
        }
        return { ok: true, data: result };
      } catch (error) {
        const refusal = brokerRefusal(
          error,
          "The switch did not finish, and nothing was changed.",
        );
        return { ok: false, status: refusal.status, error: refusal.error };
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
        return {
          ok: false,
          status: 400,
          error: "A client id and a client secret are both required.",
        };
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
