import type { Context } from "hono";
import type { AppVariables } from "../auth/guards";
import { BrokerUnconfiguredError, type GrantState } from "./broker";
import { catalogueEntry } from "./catalogue";
import {
  createDirectPluginConnectAction,
  parseConnectReturnTo,
} from "./direct-connections-connect";
import {
  buildPluginContext,
  type DirectPluginDeps,
  errJson,
} from "./direct-context";
import { createConnectionRouteHelpers } from "./route-groups/connections-shared";
import {
  forPerson,
  personRefusal,
  withVendorDeadline,
} from "./route-groups/context";
import { PluginRefusedError } from "./store";

type Ctx = Context<{ Variables: AppVariables }>;
const DISCONNECT_ERR =
  "Couldn't disconnect this account. Press Disconnect again. It's safe to repeat. Ask an admin if it keeps happening.";

export function createDirectPluginConnectionsService(deps: DirectPluginDeps) {
  const ctx = buildPluginContext(deps);
  const { store, connect, composio, activeProvider, appOfUrl } = ctx;
  const { brokeredAccountFor, consentReturnUrl, startAuthorization } =
    createConnectionRouteHelpers(ctx);
  type Resolved = Extract<
    Awaited<ReturnType<typeof brokeredAccountFor>>,
    { refusal?: undefined }
  >;
  const withAccount = async (
    c: Ctx,
    serverId: string,
    fn: (r: Resolved) => Promise<Response>,
    options?: { readOnly?: boolean },
  ): Promise<Response> => {
    const r = await brokeredAccountFor(c, serverId, options);
    return r.refusal ? errJson(r.refusal.error, r.refusal.status) : fn(r);
  };
  const withPersonAccount = (
    c: Ctx,
    serverId: string,
    fn: (
      r: Omit<Resolved, "account"> & {
        account: Extract<Resolved["account"], { holder: "person" }>;
      },
    ) => Promise<Response>,
  ) =>
    withAccount(c, serverId, async (r) =>
      r.account.holder !== "person"
        ? errJson(`${r.title} uses one shared account.`, 400)
        : fn({ ...r, account: r.account }),
    );
  const tryPerson = async (
    fn: () => Promise<Response>,
    fallback: string,
    mapRefused = false,
  ): Promise<Response> => {
    try {
      return await fn();
    } catch (error) {
      if (mapRefused && error instanceof PluginRefusedError)
        return errJson(forPerson(error.message, fallback), 400);
      const r = personRefusal(error, fallback);
      return errJson(r.error, r.status);
    }
  };
  const isUserOAuthApp = async (serverId: string) =>
    catalogueEntry(serverId)?.auth.kind === "user-oauth" ||
    Boolean(await store.remoteSignIn?.(serverId));

  return {
    connect: createDirectPluginConnectAction(deps),

    async listAll(actor: AppVariables["actor"]) {
      const [held, brokered, shared] = await Promise.all([
        store.connectionsFor(actor.id),
        store.brokeredConnectionsFor(actor.id),
        store.sharedConnections(),
      ]);
      return [
        ...held.map((r) => ({ ...r, holder: "person" as const })),
        ...brokered.map((r) => ({ ...r, holder: "person" as const })),
        ...shared,
      ].sort((a, b) => a.serverId.localeCompare(b.serverId));
    },

    confirm: (c: Ctx, serverId: string) =>
      withAccount(c, serverId, (r) =>
        tryPerson(
          async () =>
            Response.json(
              await store.confirmBrokeredConnection({
                toolkit: r.toolkit,
                account: r.account,
                by: c.var.actor.id,
              }),
            ),
          "Couldn't check whether this account is connected. This shows the last answer. Try again, or ask an admin if it keeps happening.",
        ),
      ),

    recheck: (c: Ctx, serverId: string) =>
      withAccount(c, serverId, (r) =>
        tryPerson(
          async () =>
            Response.json(
              await store.recheckBrokeredConnection({
                toolkit: r.toolkit,
                account: r.account,
                by: c.var.actor.id,
              }),
            ),
          "Couldn't check whether this connection still works. This shows the last check. Press Re-check again, or ask an admin if it keeps happening.",
          true,
        ),
      ),

    async disconnect(c: Ctx, serverId: string): Promise<Response> {
      const row = await store.serverAddress(serverId);
      if (!(row && appOfUrl(row.url))) {
        if (!(await isUserOAuthApp(serverId)))
          return errJson("That app doesn't connect this way.", 400);
        return tryPerson(
          async () =>
            Response.json(
              await store.disconnectUserOAuth({
                serverId,
                userId: c.var.actor.id,
                by: c.var.actor.id,
                reason: "self",
              }),
            ),
          DISCONNECT_ERR,
        );
      }
      return withAccount(c, serverId, (r) =>
        tryPerson(
          async () =>
            Response.json(
              await store.disconnectBrokered({
                toolkit: r.toolkit,
                account: r.account,
                by: c.var.actor.id,
                reason: r.account.holder === "deployment" ? "admin" : "self",
              }),
            ),
          DISCONNECT_ERR,
        ),
      );
    },

    async disconnectPreview(c: Ctx, serverId: string): Promise<Response> {
      const row = await store.serverAddress(serverId);
      if (!(row && appOfUrl(row.url)) && (await isUserOAuthApp(serverId)))
        return Response.json({ siblings: [], unanswered: 0 });
      return withAccount(c, serverId, (r) =>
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

    authorizations: (c: Ctx, serverId: string) =>
      withAccount(
        c,
        serverId,
        async (r) => {
          const broker = composio?.broker;
          if (!broker)
            return errJson(
              new BrokerUnconfiguredError(activeProvider, "person").message,
              503,
            );
          const actions: GrantState[] = await withVendorDeadline(() =>
            broker.grantsFor({ toolkit: r.toolkit, account: r.account }),
          ).catch(() => [
            {
              action: r.toolkit,
              state: "unknown",
              reason:
                "Couldn't read what this account allows right now. Try again in a moment.",
            },
          ]);
          return Response.json({ actions });
        },
        { readOnly: true },
      ),

    async authorize(
      c: Ctx,
      serverId: string,
      body: Record<string, unknown> | null,
    ): Promise<Response> {
      if (!composio)
        return errJson(
          new BrokerUnconfiguredError(activeProvider, "person").message,
          503,
        );
      if (!composio.broker.authorizations)
        return errJson(
          "Apps here connect once, with Connect on the app's page. They aren't authorized one action at a time.",
          503,
        );
      return withAccount(c, serverId, async (r) => {
        const action = body?.action;
        if (
          typeof action !== "string" ||
          !(await store.serverPublishesAction(serverId, action))
        )
          return errJson(`${r.title} has no action by that name.`, 400);
        if (!connect?.appUrl)
          return errJson(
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
        return "refusal" in back
          ? errJson(back.refusal.error, back.refusal.status)
          : startAuthorization(c, {
              broker: composio.broker,
              serverId,
              account: r.account,
              toolkit: r.toolkit,
              action,
              returnUrl: back.returnUrl,
            });
      });
    },

    listAccounts: (c: Ctx, serverId: string) =>
      withAccount(
        c,
        serverId,
        async (r) =>
          r.account.holder !== "person"
            ? Response.json({ accounts: [], canAddAnother: false })
            : tryPerson(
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
              ),
        { readOnly: true },
      ),

    makeDefaultAccount: (c: Ctx, serverId: string, accountId: string) =>
      withPersonAccount(c, serverId, async (r) =>
        (await store.setDefaultBrokeredAccount({
          toolkit: r.toolkit,
          userId: r.account.userId,
          id: accountId,
        }))
          ? new Response(null, { status: 204 })
          : errJson("That account isn't connected. Reload the page.", 404),
      ),

    disconnectAccount: (c: Ctx, serverId: string, accountId: string) =>
      withPersonAccount(c, serverId, (r) =>
        tryPerson(async () => {
          const ended = await store.disconnectBrokeredAccount({
            toolkit: r.toolkit,
            account: r.account,
            id: accountId,
            by: c.var.actor.id,
          });
          if (ended === null)
            return errJson(
              "That account isn't connected. Reload the page.",
              404,
            );
          return Response.json(
            "only" in ended
              ? await store.disconnectBrokered({
                  toolkit: r.toolkit,
                  account: r.account,
                  by: c.var.actor.id,
                  reason: "self",
                })
              : ended,
          );
        }, DISCONNECT_ERR),
      ),
  };
}
