import { randomUUID } from "node:crypto";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { AppVariables } from "../auth/guards";
import { createOpenTagTransport, type OpenTagTransport } from "./opentag";
import {
  handleOpenTagRun,
  type OpenTagAgentDeps,
  type PairedApprovals,
} from "./opentag-agent";
import {
  classifyDeliveryError,
  confirmSmsOp,
  type DeliveryScopeResolver,
  ownedScope,
  registerPushDeviceOp,
  startChatLinkOp,
  startSmsVerifyOp,
} from "./ops";
import { createExpoPushTransport } from "./push";
import type { DeliveryRouter } from "./router";
import type { DeliveryStore } from "./store";
import {
  createTwilioTransport,
  smsOptKeyword,
  type TwilioTransport,
  verifyTwilioRequest,
} from "./twilio";
import { DeliveryRefusedError, type DeliveryScope } from "./types";

export type { DeliveryScopeResolver } from "./ops";

function errorRoutes<E extends { Variables: AppVariables }>(routes: Hono<E>) {
  routes.onError((error, context) => {
    const mapped = classifyDeliveryError(error);
    if (mapped.unexpected) {
      console.error(
        JSON.stringify({ type: "delivery-route-error", errorType: error.name }),
      );
    }
    return context.json({ error: mapped.message }, mapped.status);
  });
}

export function createDeliveryRoutes(deps: {
  store: DeliveryStore;
  router: Pick<DeliveryRouter, "receiveNative">;
  requireUser: MiddlewareHandler<{ Variables: AppVariables }>;
  scopeFor: DeliveryScopeResolver;
  listConversations(
    owner: string,
    cursor?: string,
  ): Promise<{ channels: unknown[]; nextCursor: string | null }>;
  history(scope: DeliveryScope): Promise<unknown>;
  slack?: OpenTagTransport;
  twilio?: TwilioTransport;
  pushProjectId?: string;
}) {
  const routes = new Hono<{ Variables: AppVariables }>();
  routes.use("*", deps.requireUser, bodyLimit({ maxSize: 64 * 1024 }));
  errorRoutes(routes);
  routes.get("/", async (c) =>
    c.json({
      bindings: await deps.store.listBindings(c.var.actor.id),
      devices: (await deps.store.devices(c.var.actor.id)).map(
        ({ token: _t, ...device }) => device,
      ),
      deliveries: await deps.store.history(c.var.actor.id),
      available: {
        slack: Boolean(deps.slack),
        teams: Boolean(deps.slack),
        sms: Boolean(deps.twilio),
        push: Boolean(deps.pushProjectId),
      },
    }),
  );
  routes.delete("/bindings/:id", async (c) => {
    await deps.store.removeBinding(c.var.actor.id, c.req.param("id"));
    return c.body(null, 204);
  });
  const startChat = async (
    c: Context<{ Variables: AppVariables }>,
    fixed?: "slack" | "teams",
  ) =>
    c.json({
      ...(await startChatLinkOp(
        deps,
        c.var.actor.id,
        await c.req.json(),
        fixed,
      )),
      expiresInMinutes: 10,
    });
  routes.post("/opentag/start", (c) => startChat(c));
  routes.post("/slack/start", (c) => startChat(c, "slack"));
  routes.post("/teams/start", (c) => startChat(c, "teams"));
  routes.post("/sms/start", async (c) =>
    c.json({
      challengeId: await startSmsVerifyOp(
        deps,
        c.var.actor.id,
        await c.req.json(),
      ),
    }),
  );
  routes.post("/sms/confirm", async (c) =>
    c.json(
      { binding: await confirmSmsOp(deps, c.var.actor.id, await c.req.json()) },
      201,
    ),
  );
  routes.post("/devices", async (c) => {
    const { device } = await registerPushDeviceOp(
      deps,
      c.var.actor.id,
      await c.req.json(),
    );
    return c.json(
      { device: { id: device?.id, enabled: device?.enabled } },
      201,
    );
  });
  routes.delete("/devices/:id", async (c) => {
    await deps.store.removeDevice(c.var.actor.id, c.req.param("id"));
    return c.body(null, 204);
  });
  routes.get("/conversations", async (c) => {
    const page = await deps.listConversations(
      c.var.actor.id,
      c.req.query("cursor"),
    );
    return c.json({
      conversations: page.channels,
      nextCursor: page.nextCursor,
    });
  });
  routes.get("/conversations/:id/history", async (c) => {
    const scope = await ownedScope(deps.scopeFor, c.var.actor.id, {
      channelId: c.req.param("id"),
      agentId: z.string().min(1).parse(c.req.query("agentId")),
    });
    return c.json({ history: await deps.history(scope) });
  });
  routes.post("/conversations/:id/messages", async (c) => {
    const input = z
      .strictObject({
        agentId: z.string().min(1),
        text: z.string().trim().min(1).max(16_000),
        externalId: z.string().uuid().default(randomUUID),
      })
      .parse(await c.req.json());
    const scope = await ownedScope(deps.scopeFor, c.var.actor.id, {
      channelId: c.req.param("id"),
      agentId: input.agentId,
    });
    return c.json(
      await deps.router.receiveNative(scope, input.text, input.externalId),
      202,
    );
  });
  return routes;
}

export function createDeliveryWebhookRoutes(deps: {
  router: Pick<DeliveryRouter, "receive" | "converse" | "notify" | "smsOptOut">;
  store: Pick<
    DeliveryStore,
    | "readChallenge"
    | "consumeChallenge"
    | "bind"
    | "updateSmsStatus"
    | "findBinding"
    | "botIdentity"
  >;
  scopeFor: DeliveryScopeResolver;
  slack?: OpenTagTransport;
  twilio?: TwilioTransport;
  approvals?: PairedApprovals;
  ingestSlack?: OpenTagAgentDeps["ingestSlack"];
  identity?: OpenTagAgentDeps["identity"];
}) {
  const routes = new Hono<{ Variables: AppVariables }>();
  const provider = bodyLimit({ maxSize: 256 * 1024 });
  const agentRun = bodyLimit({ maxSize: 4 * 1024 * 1024 });
  routes.use("*", (c, next) =>
    c.req.path.endsWith("/opentag/agent")
      ? agentRun(c, next)
      : provider(c, next),
  );
  errorRoutes(routes);
  if (deps.slack) {
    const opentag = deps.slack;
    routes.post("/opentag/agent", (c) =>
      handleOpenTagRun(
        {
          opentag,
          router: deps.router,
          store: deps.store,
          scopeFor: deps.scopeFor,
          ...(deps.approvals ? { approvals: deps.approvals } : {}),
          ...(deps.ingestSlack ? { ingestSlack: deps.ingestSlack } : {}),
          ...(deps.identity ? { identity: deps.identity } : {}),
        },
        c.req.raw,
      ),
    );
  }
  if (deps.twilio) {
    const twilio = deps.twilio;
    async function signed(request: Request, url: string) {
      if (
        !request.headers
          .get("content-type")
          ?.startsWith("application/x-www-form-urlencoded")
      )
        throw new DeliveryRefusedError("Twilio must send form data.");
      const params = new URLSearchParams(await request.text());
      return verifyTwilioRequest({
        url,
        params,
        token: twilio.config.authToken,
        signature: request.headers.get("x-twilio-signature"),
      })
        ? params
        : null;
    }
    routes.post("/sms", async (c) => {
      const params = await signed(c.req.raw, twilio.config.webhookUrl);
      if (!params) return c.json({ error: "Invalid Twilio signature." }, 401);
      if (
        params.get("AccountSid") !== twilio.config.accountSid ||
        params.get("To") !== twilio.config.from
      )
        return c.json({ error: "Unrecognised Twilio destination." }, 403);
      const from = params.get("From"),
        id = params.get("MessageSid"),
        text = params.get("Body");
      const keyword = smsOptKeyword(params.get("OptOutType"), text);
      if (from && keyword) {
        if (keyword !== "HELP")
          await deps.router.smsOptOut(
            twilio.config.accountSid,
            from,
            keyword === "STOP",
          );
        return c.body("<Response/>", 200, { "content-type": "text/xml" });
      }
      if (from && id && text)
        await deps.router.receive({
          source: "sms",
          realm: twilio.config.accountSid,
          identity: from,
          externalId: id,
          text,
        });
      return c.body("<Response/>", 200, { "content-type": "text/xml" });
    });
    if (twilio.config.statusUrl)
      routes.post("/sms/status", async (c) => {
        const params = await signed(c.req.raw, twilio.config.statusUrl ?? "");
        if (!params) return c.json({ error: "Invalid Twilio signature." }, 401);
        if (params.get("AccountSid") !== twilio.config.accountSid)
          return c.json({ error: "Unrecognised account." }, 403);
        const id = params.get("MessageSid"),
          status = params.get("MessageStatus");
        if (
          id &&
          (status === "delivered" ||
            status === "sent" ||
            status === "failed" ||
            status === "undelivered")
        )
          await deps.store.updateSmsStatus(
            id,
            status === "undelivered" ? "failed" : status,
            params.get("ErrorCode"),
          );
        return c.body(null, 204);
      });
  }
  return routes;
}

export function configuredDeliveryProviders(
  publicBaseUrl: string,
  env: Record<string, string | undefined> = process.env,
) {
  const webhookBase = env.DELIVERY_PUBLIC_URL?.trim() || publicBaseUrl;
  if (!/^https?:\/\//.test(webhookBase))
    throw new Error("DELIVERY_PUBLIC_URL must be an http(s) URL.");
  const base = new URL(webhookBase).origin;
  const configured = (names: string[]) => {
    if (!names.some((n) => env[n]?.trim())) return null;
    const missing = names.filter((n) => !env[n]?.trim());
    if (missing.length)
      throw new Error(
        `Delivery configuration is incomplete: ${missing.join(", ")}.`,
      );
    return names.map((n) => env[n]?.trim() ?? "");
  };
  const legacySlack = [
    "SLACK_CLIENT_ID",
    "SLACK_CLIENT_SECRET",
    "SLACK_BOT_TOKEN",
    "SLACK_TEAM_ID",
    "SLACK_SIGNING_SECRET",
  ].filter((n) => env[n]?.trim());
  if (legacySlack.length)
    throw new Error(
      `Direct Slack delivery was replaced by the OpenTag pairing. Unset ${legacySlack.join(", ")} and set OPENTAG_SHARED_SECRET (and OPENTAG_URL for proactive messages).`,
    );
  const opentagSecret = env.OPENTAG_SHARED_SECRET?.trim();
  const opentagUrl = env.OPENTAG_URL?.trim();
  const opentagIcon = env.OPENTAG_BOT_ICON_URL_TEMPLATE?.trim();
  if ((opentagUrl || opentagIcon) && !opentagSecret)
    throw new Error(
      "Delivery configuration is incomplete: OPENTAG_SHARED_SECRET.",
    );
  if (opentagSecret && opentagSecret.length < 32)
    throw new Error("OPENTAG_SHARED_SECRET must be at least 32 characters.");
  if (opentagUrl && !/^https?:\/\//.test(opentagUrl))
    throw new Error("OPENTAG_URL must be an http(s) URL.");
  if (opentagIcon && !opentagIcon.startsWith("https://"))
    throw new Error("OPENTAG_BOT_ICON_URL_TEMPLATE must be an https URL.");
  const opentag = opentagSecret
    ? createOpenTagTransport({
        secret: opentagSecret,
        ...(opentagUrl ? { url: opentagUrl } : {}),
        ...(opentagIcon ? { iconUrlTemplate: opentagIcon } : {}),
      })
    : undefined;
  const smsValues = configured([
    "TWILIO_ACCOUNT_SID",
    "TWILIO_AUTH_TOKEN",
    "TWILIO_VERIFY_SERVICE_SID",
    "TWILIO_FROM_NUMBER",
  ]);
  const pushProjectId = env.EXPO_PROJECT_ID?.trim();
  if (pushProjectId && !z.uuid().safeParse(pushProjectId).success)
    throw new Error(
      "EXPO_PROJECT_ID must be the native app's EAS project UUID.",
    );
  return {
    slack: opentag,
    teams: opentag,
    sms: smsValues
      ? createTwilioTransport({
          accountSid: smsValues[0] ?? "",
          authToken: smsValues[1] ?? "",
          verifyServiceSid: smsValues[2] ?? "",
          from: smsValues[3] ?? "",
          webhookUrl: `${base}/api/delivery/webhooks/sms`,
          statusUrl: `${base}/api/delivery/webhooks/sms/status`,
        })
      : undefined,
    push: pushProjectId
      ? createExpoPushTransport({
          projectId: pushProjectId,
          accessToken: env.EXPO_ACCESS_TOKEN,
        })
      : undefined,
    pushProjectId,
  };
}
