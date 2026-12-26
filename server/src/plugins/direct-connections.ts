import type { Context } from "hono";
import type { AppVariables } from "../auth/guards";
import { BrokerUnconfiguredError, type GrantState } from "./broker";
import { catalogueEntry } from "./catalogue";
import {
  createDirectPluginConnectAction,
  parseConnectReturnTo,
} from "./direct-connections-connect";
import { buildPluginContext, type DirectPluginDeps } from "./direct-context";
import { createConnectionRouteHelpers } from "./route-groups/connections-shared";
import {
  forPerson,
  personRefusal,
  withVendorDeadline,
} from "./route-groups/context";
import { PluginRefusedError } from "./store";

export function createDirectPluginConnectionsService(deps: DirectPluginDeps) {
  const ctx = buildPluginContext(deps);
  const { store, connect, composio, activeProvider, appOfUrl } = ctx;
  const { brokeredAccountFor, consentReturnUrl, startAuthorization } =
    createConnectionRouteHelpers(ctx);
  const connectAction = createDirectPluginConnectAction(deps);
  const DISCONNECT_ERR =
    "Couldn't disconnect this account. Press Disconnect again. It's safe to repeat. Ask an admin if it keeps happening.";
  const err = (error: string, status: number) =>
    Response.json({ error }, { status });
  type Resolved = Extract<
    Awaited<ReturnType<typeof brokeredAccountFor>>,
    { refusal?: undefined }
  >;
  const withAccount = async (
    context: Context<{ Variables: AppVariables }>,
    serverId: string,
    fn: (resolved: Resolved) => Promise<Response>,
    options?: { readOnly?: boolean },
  ): Promise<Response> => {
    const resolved = await brokeredAccountFor(context, serverId, options);
    if (resolved.refusal)
      return err(resolved.refusal.error, resolved.refusal.status);
    return fn(resolved);
  };
  const withPersonAccount = (
    context: Context<{ Variables: AppVariables }>,
    serverId: string,
    fn: (
      resolved: Omit<Resolved, "account"> & {
        account: Extract<Resolved["account"], { holder: "person" }>;
      },
    ) => Promise<Response>,
  ) =>
    withAccount(context, serverId, async (r) =>
      r.account.holder !== "person"
        ? err(`${r.title} uses one shared account.`, 400)
        : fn({ ...r, account: r.account }),
    );
  const tryPerson = async (
    fn: () => Promise<Response>,
    fallback: string,
  ): Promise<Response> => {
    try {
      return await fn();
    } catch (error) {
      const r = personRefusal(error, fallback);
      return err(r.error, r.status);
    }
  };
  const isUserOAuthApp = async (serverId: string) =>
    catalogueEntry(serverId)?.auth.kind === "user-oauth" ||
    Boolean(await store.remoteSignIn?.(serverId));

  return {
    connect: connectAction,

    async listAll(actor: AppVariables["actor"]) {
      const [held, brokered, shared] = await Promise.all([
        store.connectionsFor(actor.id),
        store.brokeredConnectionsFor(actor.id),
        store.sharedConnections(),
      ]);
      return [
        ...held.map((row) => ({ ...row, holder: "person" as const })),
        ...brokered.map((row) => ({ ...row, holder: "person" as const })),
        ...shared,
      ].sort((a, b) => a.serverId.localeCompare(b.serverId));
    },

    confirm: (
      context: Context<{ Variables: AppVariables }>,
      serverId: string,
    ) =>
      withAccount(context, serverId, (r) =>
        tryPerson(
          async () =>
            Response.json(
              await store.confirmBrokeredConnection({
                toolkit: r.toolkit,
                account: r.account,
                by: context.var.actor.id,
              }),
            ),
          "Couldn't check whether this account is connected. This shows the last answer. Try again, or ask an admin if it keeps happening.",
        ),
      ),

    recheck: (
      context: Context<{ Variables: AppVariables }>,
      serverId: string,
    ) =>
      withAccount(context, serverId, async (r) => {
        const generic =
          "Couldn't check whether this connection still works. This shows the last check. Press Re-check again, or ask an admin if it keeps happening.";
        try {
          return Response.json(
            await store.recheckBrokeredConnection({
              toolkit: r.toolkit,
              account: r.account,
              by: context.var.actor.id,
            }),
          );
        } catch (error) {
          if (error instanceof PluginRefusedError)
            return err(forPerson(error.message, generic), 400);
          const refusal = personRefusal(error, generic);
          return err(refusal.error, refusal.status);
        }
      }),

    async disconnect(
      context: Context<{ Variables: AppVariables }>,
      serverId: string,
    ): Promise<Response> {
      const row = await store.serverAddress(serverId);
      if (!(row && appOfUrl(row.url))) {
        if (!(await isUserOAuthApp(serverId)))
          return err("That app doesn't connect this way.", 400);
        return tryPerson(
          async () =>
            Response.json(
              await store.disconnectUserOAuth({
                serverId,
                userId: context.var.actor.id,
                by: context.var.actor.id,
                reason: "self",
              }),
            ),
          DISCONNECT_ERR,
        );
      }
      return withAccount(context, serverId, (r) =>
        tryPerson(
          async () =>
            Response.json(
              await store.disconnectBrokered({
                toolkit: r.toolkit,
                account: r.account,
                by: context.var.actor.id,
                reason: r.account.holder === "deployment" ? "admin" : "self",
              }),
            ),
          DISCONNECT_ERR,
        ),
      );
    },

    async disconnectPreview(
      context: Context<{ Variables: AppVariables }>,
      serverId: string,
    ): Promise<Response> {
      const row = await store.serverAddress(serverId);
      if (!(row && appOfUrl(row.url)) && (await isUserOAuthApp(serverId)))
        return Response.json({ siblings: [], unanswered: 0 });
      return withAccount(context, serverId, (r) =>
        tryPerson(
          async () =>
            Response.json(
              await store.siblingApps({
                toolkit: r.toolkit,
                account: r.account,
              }),
            ),
          "Couldn't work out which other apps share this connection. Try again.",
        ),
      );
    },

    authorizations: (
      context: Context<{ Variables: AppVariables }>,
      serverId: string,
    ) =>
      withAccount(
        context,
        serverId,
        async (r) => {
          const broker = composio?.broker;
          if (!broker)
            return err(
              new BrokerUnconfiguredError(activeProvider, "person").message,
              503,
            );
          let actions: GrantState[];
          try {
            actions = await withVendorDeadline(() =>
              broker.grantsFor({ toolkit: r.toolkit, account: r.account }),
            );
          } catch {
            actions = [
              {
                action: r.toolkit,
                state: "unknown",
                reason:
                  "Couldn't read what this account allows right now. Try again in a moment.",
              },
            ];
          }
          return Response.json({ actions });
        },
        { readOnly: true },
      ),

    async authorize(
      context: Context<{ Variables: AppVariables }>,
      serverId: string,
      body: Record<string, unknown> | null,
    ): Promise<Response> {
      if (!composio)
        return err(
          new BrokerUnconfiguredError(activeProvider, "person").message,
          503,
        );
      if (!composio.broker.authorizations)
        return err(
          "Apps here connect once, with Connect on the app's page. They aren't authorized one action at a time.",
          503,
        );
      return withAccount(context, serverId, async (r) => {
        const action = body?.action;
        if (
          typeof action !== "string" ||
          !(await store.serverPublishesAction(serverId, action))
        )
          return err(`${r.title} has no action by that name.`, 400);
        if (!connect?.appUrl)
          return err(
            "Connecting apps isn't set up yet. Ask an admin to set SUPABOTS_APP_URL.",
            503,
          );
        const { returnTo, fromDesktop } = parseConnectReturnTo(body?.returnTo);
        const back = consentReturnUrl(
          connect.appUrl,
          serverId,
          returnTo,
          "Couldn't build the address to bring you back to, so nothing was started.",
          fromDesktop,
        );
        if ("refusal" in back)
          return err(back.refusal.error, back.refusal.status);
        return startAuthorization(context, {
          broker: composio.broker,
          serverId,
          account: r.account,
          toolkit: r.toolkit,
          action,
          returnUrl: back.returnUrl,
        });
      });
    },

    listAccounts: (
      context: Context<{ Variables: AppVariables }>,
      serverId: string,
    ) =>
      withAccount(
        context,
        serverId,
        async (r) => {
          if (r.account.holder !== "person")
            return Response.json({ accounts: [], canAddAnother: false });
          return tryPerson(
            async () =>
              Response.json({
                accounts: await withVendorDeadline(() =>
                  store.syncBrokeredAccounts({
                    toolkit: r.toolkit,
                    account: r.account,
                  }),
                ),
                canAddAnother: Boolean(composio?.broker.accountsOf),
              }),
            `Couldn't list your ${r.title} accounts. Reload the page.`,
          );
        },
        { readOnly: true },
      ),

    makeDefaultAccount: (
      context: Context<{ Variables: AppVariables }>,
      serverId: string,
      accountId: string,
    ) =>
      withPersonAccount(context, serverId, async (r) =>
        (await store.setDefaultBrokeredAccount({
          toolkit: r.toolkit,
          userId: r.account.userId,
          id: accountId,
        }))
          ? new Response(null, { status: 204 })
          : err("That account isn't connected. Reload the page.", 404),
      ),

    disconnectAccount: (
      context: Context<{ Variables: AppVariables }>,
      serverId: string,
      accountId: string,
    ) =>
      withPersonAccount(context, serverId, (r) =>
        tryPerson(async () => {
          const ended = await store.disconnectBrokeredAccount({
            toolkit: r.toolkit,
            account: r.account,
            id: accountId,
            by: context.var.actor.id,
          });
          if (ended === null)
            return err("That account isn't connected. Reload the page.", 404);
          return Response.json(
            "only" in ended
              ? await store.disconnectBrokered({
                  toolkit: r.toolkit,
                  account: r.account,
                  by: context.var.actor.id,
                  reason: "self",
                })
              : ended,
          );
        }, DISCONNECT_ERR),
      ),
  };
}
