import {
  enterpriseControls,
  mcpAddressRefusal,
  normalizedServerAddress,
} from "../admin/controls";
import type { AppVariables } from "../auth/guards";
import { CATALOGUE, catalogueEntry, customUrlRefusal } from "./catalogue";
import {
  buildPluginContext,
  type DirectOutcome,
  type DirectPluginDeps,
} from "./direct-context";
import {
  BROKERED_ID_PREFIXES,
  BROKERED_SCREEN_NAMES,
  MEMORY_TOOLS_SERVER,
} from "./plugin-store/model";
import {
  probeRemoteServer,
  type RemoteOAuthConfig,
  RemoteServerRefusedError,
} from "./remote-oauth";
import {
  CatalogueEntryUnknownError,
  CustomServerRefusedError,
  deploymentFaultSentence,
  isDeploymentFault,
  type ServerRecord,
} from "./store";

export function serverIdFor(title: string, taken: ReadonlySet<string>): string {
  let base = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 34)
    .replace(/-+$/g, "");
  if (base.length < 2) base = `mcp-${base || "server"}`.replace(/-+$/g, "");
  const reserved = (id: string) =>
    catalogueEntry(id) !== null ||
    id === MEMORY_TOOLS_SERVER ||
    id === "new" ||
    id === "browse" ||
    BROKERED_SCREEN_NAMES.some(([screen]) => screen === id) ||
    BROKERED_ID_PREFIXES.some(({ idPrefix }) => id.startsWith(idPrefix));
  if (reserved(base)) base = `mcp-${base}`.slice(0, 34).replace(/-+$/g, "");
  if (!taken.has(base)) return base;
  for (let n = 2; n < 100; n += 1) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export function addressRefusalFor(refusal: string): string {
  if (refusal === "That is not a URL.") {
    return "Enter the full address, starting with https://.";
  }
  if (refusal === "An MCP server must be reached over https.") {
    return "Use the server's https address. Supabots doesn't send your data over plain http.";
  }
  if (refusal.startsWith("Put the credential in the token field")) {
    return "Take the key out of the address and put it in the Key field.";
  }
  return "Supabots can't reach that address. Use the server's public address, for example https://mcp.example.com/mcp.";
}

export function createDirectCustomAppsService(deps: DirectPluginDeps) {
  const { store, connect, actorEmail } = buildPluginContext(deps);
  const fail = (
    status: 400 | 403 | 409,
    error: string,
    extra?: { code?: string; extra?: Record<string, unknown> },
  ): DirectOutcome<never> => ({ ok: false, status, error, ...extra });
  const mapErr = (error: unknown): DirectOutcome<never> => {
    if (
      error instanceof CustomServerRefusedError ||
      error instanceof CatalogueEntryUnknownError
    )
      return fail(400, error.message);
    if (isDeploymentFault(error))
      return fail(409, deploymentFaultSentence(error));
    throw error;
  };

  return {
    async addServerByUrl(
      actor: AppVariables["actor"],
      body: { title?: unknown; url?: unknown; token?: unknown },
    ): Promise<DirectOutcome<{ server: ServerRecord; signIn: boolean }>> {
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const url = typeof body.url === "string" ? body.url.trim() : "";
      const token = typeof body.token === "string" ? body.token.trim() : "";
      if (!title || !url)
        return fail(400, "Give the server a name and an address.");
      if (title.length > 60)
        return fail(400, "Keep the name under 60 characters.");
      const urlRefusal = customUrlRefusal(url);
      if (urlRefusal) return fail(400, addressRefusalFor(urlRefusal));
      const isAdmin = actor.role === "admin";
      if (token && !isAdmin)
        return fail(
          403,
          "Every Bot that uses this server would use that key, so only an admin can add one. Ask an admin to add it.",
        );
      const notApproved = mcpAddressRefusal(url);
      if (notApproved)
        return fail(
          403,
          isAdmin
            ? "The MCP allowlist is on, and this server isn't on it. Approve it to add it."
            : notApproved,
          { code: "not-approved", extra: { canApprove: isAdmin } },
        );
      const servers = await store.listServers();
      const address = normalizedServerAddress(url);
      const already = servers.find(
        (server) => normalizedServerAddress(server.url) === address,
      );
      if (already)
        return fail(409, `That server is already here, as ${already.title}.`, {
          extra: { serverId: already.id },
        });
      const curatedMatches = CATALOGUE.filter(
        (entry) =>
          entry.host &&
          entry.path &&
          address !== null &&
          normalizedServerAddress(`${entry.host}${entry.path}`) === address,
      );
      const curatedMatch =
        (token
          ? curatedMatches.find((e) => e.auth.kind === "deployment-bearer")
          : curatedMatches.find((e) => e.auth.kind !== "deployment-bearer")) ??
        curatedMatches[0];
      if (curatedMatch)
        return fail(
          409,
          `${curatedMatch.title} is already in the Connections catalogue — set it up there to keep its built-in tool classifications.`,
          {
            code: "curated-catalogue-match",
            extra: { catalogueKey: curatedMatch.key },
          },
        );
      const id = serverIdFor(title, new Set(servers.map((s) => s.id)));
      let oauth: RemoteOAuthConfig | undefined;
      if (!token) {
        let probe: Awaited<ReturnType<typeof probeRemoteServer>>;
        try {
          probe = await probeRemoteServer(url);
        } catch (error) {
          if (error instanceof RemoteServerRefusedError)
            return fail(400, error.message);
          throw error;
        }
        if (probe.kind === "key")
          return fail(
            400,
            `${title} needs a key to connect. Add the key it gave you and try again.`,
            { code: "needs-key" },
          );
        if (probe.kind === "oauth") oauth = probe.config;
      }
      let storedCredentialId: string | undefined;
      let serverCreated = false;
      const by = actorEmail({ var: { actor } });
      try {
        const credentialId = token
          ? await store.storeServerKey({ serverId: id, token })
          : undefined;
        storedCredentialId = credentialId;
        let server = await store.addCustomServer({
          id,
          title,
          url,
          ...(credentialId ? { credentialId } : {}),
          ...(oauth ? { oauth } : { oauth: null }),
          by,
          actorId: actor.id,
        });
        serverCreated = true;
        if (oauth) {
          let registered: unknown = null;
          let refusedWith: string | null = null;
          try {
            registered = await store.ensureOAuthClient(id, by);
          } catch (error) {
            if (!(error instanceof RemoteServerRefusedError)) throw error;
            refusedWith = error.message;
          }
          if (!registered) {
            await store.removeServer(id, by);
            return {
              ok: false,
              status: 400,
              error:
                refusedWith ??
                (connect?.publicUrl
                  ? `Couldn't set up signing in to ${title}. Try again in a moment.`
                  : "Signing in to a server isn't set up yet. Set SUPABOTS_PUBLIC_URL."),
            };
          }
        }
        if (!oauth && server.tools.length === 0 && server.lastError) {
          const reason = server.lastError;
          await store.removeServer(id, by);
          return {
            ok: false,
            status: 400,
            error: `Couldn't connect to ${title}. ${reason}`,
          };
        }
        await enterpriseControls()?.refresh();
        server =
          (await store.listServers()).find((row) => row.id === id) ?? server;
        return {
          ok: true,
          status: 201,
          data: { server, signIn: Boolean(oauth) },
        };
      } catch (error) {
        if (storedCredentialId && !serverCreated)
          await store.revokeServerKey(storedCredentialId).catch(() => {});
        return mapErr(error);
      }
    },

    async replaceCustomServer(
      actor: AppVariables["actor"],
      appId: string,
      body: Record<string, unknown>,
    ): Promise<DirectOutcome<{ server: ServerRecord }>> {
      if (actor.role !== "admin")
        return fail(403, "Only an admin can do this.", { code: "admin_only" });
      if (
        !appId.trim() ||
        typeof body.title !== "string" ||
        !body.title.trim() ||
        typeof body.url !== "string" ||
        !body.url.trim()
      )
        return fail(400, "A name, a title and a URL are required.");
      if (
        body.credentialId !== undefined &&
        (typeof body.credentialId !== "string" || !body.credentialId.trim())
      )
        return fail(400, "A credential id must be a non-empty string.");
      if (
        body.entraScope !== undefined &&
        body.entraScope !== null &&
        (typeof body.entraScope !== "string" || !body.entraScope.trim())
      )
        return fail(
          400,
          "An Entra scope must be a non-empty string, or null to stop reaching the server as the signed-in person.",
        );
      try {
        const server = await store.addCustomServer({
          id: appId.trim(),
          title: body.title.trim(),
          url: body.url.trim(),
          credentialId:
            typeof body.credentialId === "string"
              ? body.credentialId.trim()
              : undefined,
          entraScope:
            typeof body.entraScope === "string"
              ? body.entraScope.trim()
              : body.entraScope === null
                ? null
                : undefined,
          by: actorEmail({ var: { actor } }),
          actorId: actor.id,
        });
        return { ok: true, data: { server } };
      } catch (error) {
        return mapErr(error);
      }
    },
  };
}
