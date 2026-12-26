import type { Context } from "hono";
import type { AppVariables } from "../auth/guards";
import { appsPage, askAdminTo } from "../edition";
import {
  BrokerAccountHeldError,
  type BrokerField,
  BrokerUnconfiguredError,
  isFieldScheme,
  schemeKind,
} from "./broker";
import { catalogueEntry } from "./catalogue";
import {
  sharedAccountOnly,
  sharedAccountOnlySentence,
} from "./deployment-clients";
import {
  buildPluginContext,
  type DirectPluginDeps,
  errJson,
} from "./direct-context";
import { connectionGuide, fieldsForPerson } from "./key-guides";
import {
  authorizationUrlFor,
  type ConnectOrigin,
  challengeFor,
  createVerifier,
  redirectUriFor,
  sealConnectState,
} from "./oauth";
import {
  RemoteServerRefusedError,
  startRemoteAuthorization,
} from "./remote-oauth";
import { createConnectionRouteHelpers } from "./route-groups/connections-shared";
import {
  forPerson,
  personRefusal,
  withVendorDeadline,
} from "./route-groups/context";
import { anotherArcadeAccount } from "./shared-accounts";
import {
  CatalogueEntryUnknownError,
  type OAuthClient,
  OAuthClientReadError,
  PluginRefusedError,
} from "./store";

const RETURN_ORIGINS: Record<string, ConnectOrigin> = {
  desktop: "desktop",
  apps: "admin",
  admin: "admin",
  popup: "popup",
  connections: "settings",
};

export const parseConnectReturnTo = (
  raw: unknown,
  defaultOrigin: ConnectOrigin = "settings",
): { returnTo: ConnectOrigin; fromDesktop: boolean } => {
  const returnTo =
    (typeof raw === "string" ? RETURN_ORIGINS[raw] : undefined) ??
    defaultOrigin;
  return { returnTo, fromDesktop: returnTo === "desktop" };
};

export function createDirectPluginConnectAction(deps: DirectPluginDeps) {
  const ctx = buildPluginContext(deps);
  const { store, connect, composio, activeProvider, appOfUrl, actorEmail } =
    ctx;
  const { brokeredAccountFor, consentReturnUrl, startAuthorization } =
    createConnectionRouteHelpers(ctx);
  const failPerson = (error: unknown, fallback: string) => {
    const r = personRefusal(error, fallback);
    return errJson(r.error, r.status);
  };

  return async function connectServer(
    context: Context<{ Variables: AppVariables }>,
    serverId: string,
    body: Record<string, unknown> | null,
    options: { allowAnother?: boolean } = {},
  ): Promise<Response> {
    const row = await store.serverAddress(serverId);
    const toolkit = row ? appOfUrl(row.url) : null;
    const { returnTo: requestedOrigin, fromDesktop } =
      context.req.query("from") === "desktop"
        ? { returnTo: "desktop" as const, fromDesktop: true }
        : context.req.query("popup") === "1"
          ? { returnTo: "popup" as const, fromDesktop: false }
          : parseConnectReturnTo(
              body?.returnTo ?? context.req.query("returnTo"),
            );

    if (row && toolkit) {
      if (schemeKind(row.authScheme) === "none")
        return errJson(
          `${row.title} needs no account, so there's nothing to connect. Bots that can use it already work.`,
          400,
        );
      const resolved = await brokeredAccountFor(context, serverId);
      if (resolved.refusal)
        return errJson(resolved.refusal.error, resolved.refusal.status);
      const { account } = resolved;
      if (account.holder === "person" && sharedAccountOnly(row.authScheme))
        return errJson(sharedAccountOnlySentence(row.title), 403);
      if (!composio)
        return errJson(
          new BrokerUnconfiguredError(activeProvider, "person").message,
          503,
        );
      const existing = await store.brokeredConnection({ toolkit, account });
      if (
        existing &&
        account.holder === "deployment" &&
        !composio.broker.authorizations
      )
        return errJson(
          `${row.title} already has a shared account connected. Disconnect it first if you want to connect a different one.`,
          409,
        );
      const another = Boolean(existing) && account.holder === "person";
      const anotherArcade =
        another &&
        options.allowAnother &&
        body?.anotherAccount === true &&
        composio.broker.authorizations !== null &&
        account.holder === "person"
          ? anotherArcadeAccount(account)
          : null;
      const authScheme = row.authScheme;
      if (isFieldScheme(authScheme)) {
        const submitted =
          typeof body?.values === "object" &&
          body.values !== null &&
          !Array.isArray(body.values)
            ? (body.values as Record<string, unknown>)
            : null;
        let published: BrokerField[];
        try {
          published = await withVendorDeadline(() =>
            composio.broker.connectionFields({ toolkit, authScheme }),
          );
        } catch (error) {
          return failPerson(
            error,
            `Couldn't find out what ${row.title} needs to connect. Try again, or ask an admin if it keeps happening.`,
          );
        }
        if (submitted === null) {
          const guideUrl = composio.broker.connectionGuideUrl?.bind(
            composio.broker,
          );
          const link = guideUrl
            ? await withVendorDeadline(() =>
                guideUrl({ toolkit, authScheme }),
              ).catch(() => null)
            : null;
          return Response.json({
            fields: fieldsForPerson(toolkit, published),
            guide: connectionGuide({
              toolkit,
              title: row.title,
              published: link,
            }),
          });
        }
        if (published.length === 0 || published.every((f) => !f.required)) {
          const why =
            published.length === 0
              ? "doesn't ask for anything to connect with"
              : `marks nothing as required (only ${published.map((f) => f.name).join(", ")})`;
          return errJson(
            `${row.title} ${why}, so no account was made. ${askAdminTo(`remove it under ${appsPage()} and add it again`)}.`,
            400,
          );
        }
        const names = new Set(published.map((f) => f.name));
        const values: Record<string, string> = Object.create(null);
        for (const [name, value] of Object.entries(submitted)) {
          if (!names.has(name) || typeof value !== "string")
            return errJson(
              `That isn't the form ${row.title} asks for, so nothing was sent. Press Connect again and fill in the form it shows.`,
              400,
            );
          values[name] = value;
        }
        const missing = published
          .filter((f) => f.required && !(values[f.name] ?? "").trim())
          .map((f) => f.name);
        if (missing.length > 0)
          return errJson(
            `${row.title} needs ${missing.join(", ")}, so nothing was sent. Fill in every required box and press Connect again.`,
            400,
          );
        try {
          return Response.json(
            await store.connectBrokeredWithFields({
              toolkit,
              account,
              by: context.var.actor.id,
              values,
            }),
          );
        } catch (error) {
          const generic = `Couldn't connect ${row.title} with what you entered. Try again, or ask an admin if it keeps happening.`;
          return error instanceof PluginRefusedError
            ? errJson(forPerson(error.message, generic), 400)
            : failPerson(error, generic);
        }
      }
      if (schemeKind(authScheme) === "unreadable")
        return errJson(
          `Supabots can't tell how ${row.title} connects, so no account was made. ${askAdminTo(`remove it under ${appsPage()} and add it again`)}.`,
          400,
        );
      if (!connect?.appUrl)
        return errJson(
          "Connecting apps isn't set up yet. Ask an admin to set SUPABOTS_APP_URL.",
          503,
        );
      const returnTo: ConnectOrigin =
        account.holder === "deployment" ? "admin" : requestedOrigin;
      const adoptHeld = async (): Promise<Response> => {
        try {
          const confirmed = await store.confirmBrokeredConnection({
            toolkit,
            account,
            by: context.var.actor.id,
            pressed: "connect",
          });
          return confirmed.connected
            ? Response.json(confirmed)
            : errJson(
                `Supabots was told an account for ${row.title} is already connected, but found none when it checked. Nothing was connected. Press Connect again, or ask an admin if it keeps happening.`,
                409,
              );
        } catch (error) {
          return failPerson(
            error,
            `Couldn't check whether ${row.title} is already connected. Try again, or ask an admin if it keeps happening.`,
          );
        }
      };
      const startErr = `Couldn't start connecting ${row.title}. Try again, or ask an admin if it keeps happening.`;
      const back = consentReturnUrl(
        connect.appUrl,
        serverId,
        returnTo,
        startErr,
        fromDesktop,
      );
      if ("refusal" in back)
        return errJson(back.refusal.error, back.refusal.status);
      if (composio.broker.authorizations)
        return startAuthorization(context, {
          broker: composio.broker,
          serverId,
          account: anotherArcade ?? account,
          toolkit,
          action: null,
          returnUrl: back.returnUrl,
          held: adoptHeld,
        });
      try {
        const { redirectUrl } = await withVendorDeadline(() =>
          composio.broker.authorize({
            account,
            toolkit,
            returnUrl: back.returnUrl,
            ...(another ? { another: true } : {}),
          }),
        );
        return Response.json({ authorizationUrl: redirectUrl });
      } catch (error) {
        return error instanceof BrokerAccountHeldError
          ? adoptHeld()
          : failPerson(error, startErr);
      }
    }

    if (!connect?.publicUrl)
      return errJson(
        "Connecting apps isn't set up yet. Ask an admin to set SUPABOTS_PUBLIC_URL.",
        503,
      );
    const sealState = (verifier: string) =>
      sealConnectState(
        {
          userId: context.var.actor.id,
          serverId,
          verifier,
          returnTo: requestedOrigin,
        },
        connect.encryptionKey,
      );
    const clientReadFail = async (title: string) => {
      await store.recordOAuthClientReadFailure({
        serverId,
        actorId: context.var.actor.id,
      });
      return errJson(
        `Couldn't connect ${title}. Try again, or ask an admin if it keeps happening.`,
        503,
      );
    };
    const entry = catalogueEntry(serverId);
    const remote = entry ? null : await store.remoteSignIn(serverId);
    if (remote) {
      let remoteClient: OAuthClient | null;
      try {
        remoteClient = await store.ensureOAuthClient(
          serverId,
          actorEmail(context),
        );
      } catch (error) {
        if (error instanceof RemoteServerRefusedError)
          return errJson(error.message, 502);
        if (error instanceof OAuthClientReadError)
          return clientReadFail(remote.title);
        throw error;
      }
      if (!remoteClient)
        return errJson(
          `Couldn't set up ${remote.title}. Try again in a moment.`,
          502,
        );
      try {
        const started = await startRemoteAuthorization({
          config: remote.config,
          client: remoteClient,
          redirectUri: redirectUriFor(connect.publicUrl),
        });
        started.authorizationUrl.searchParams.set(
          "state",
          await sealState(started.verifier),
        );
        return Response.json({
          authorizationUrl: started.authorizationUrl.toString(),
        });
      } catch {
        return errJson(
          `${remote.title} signs people in a way Supabots doesn't support yet.`,
          502,
        );
      }
    }
    if (entry?.auth.kind !== "user-oauth")
      return errJson(
        `${serverId} is not connected as an individual person.`,
        400,
      );
    let client: OAuthClient | null;
    try {
      client =
        (await store.oauthClientFor(serverId)) ??
        (entry.auth.clientRegistration === "dynamic"
          ? await store.ensureOAuthClient(serverId, actorEmail(context))
          : null);
    } catch (error) {
      if (error instanceof CatalogueEntryUnknownError)
        return errJson(
          `${entry.title} hasn't been added yet. Ask an admin to add it.`,
          409,
        );
      if (error instanceof OAuthClientReadError)
        return clientReadFail(entry.title);
      throw error;
    }
    if (!client) {
      const dynamic = entry.auth.clientRegistration === "dynamic";
      return errJson(
        dynamic
          ? `Couldn't set up ${entry.title}. Try again, or check ${entry.title}'s status if it keeps happening.`
          : `${entry.title} isn't set up yet. Ask an admin to finish setting it up.`,
        dynamic ? 502 : 409,
      );
    }
    const verifier = createVerifier();
    return Response.json({
      authorizationUrl: authorizationUrlFor({
        auth: entry.auth,
        clientId: client.clientId,
        redirectUri: redirectUriFor(connect.publicUrl),
        state: await sealState(verifier),
        codeChallenge: challengeFor(verifier),
      }),
    });
  };
}
