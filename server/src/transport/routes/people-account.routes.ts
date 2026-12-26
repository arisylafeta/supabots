import { type AuditStore, recordAuditEvent } from "../../audit/sink";
import {
  githubAuthorizationUrl,
  githubRedirectUri,
  sealGithubState,
} from "../../identity/github-oauth";
import { PROVIDERS } from "../../identity/providers";
import type { IdentityStore } from "../../identity/store";
import * as O from "../org";

const r1 = O.tagOp("API keys");
const r2 = O.tagOp("Sessions");
const r3 = O.tagOp("Linked accounts");

export interface PeopleAccountRouteDeps {
  config: {
    githubApp?: { clientId: string };
    publicUrl?: string;
    keyEncryptionKey: string;
  };
  identity?: IdentityStore;
  auditStore?: AuditStore;
  hasGithubIdentityCallback?: boolean;
  coworker?: { delivery?: { hasSlackIdentity?: boolean } };
}

/** Org-scoped API keys, sessions, and linked accounts for a person (8 chained routes). */
export function createPeopleAccountRoutes(deps: PeopleAccountRouteDeps) {
  const { config, identity, auditStore, hasGithubIdentityCallback, coworker } =
    deps;
  const slackLinking = Boolean(coworker?.delivery?.hasSlackIdentity);
  const githubConfig =
    hasGithubIdentityCallback && config.githubApp && config.publicUrl
      ? {
          clientId: config.githubApp.clientId,
          publicUrl: config.publicUrl,
          encryptionKey: config.keyEncryptionKey,
        }
      : undefined;
  const noIdentity = (c: Parameters<typeof O.problem>[0]) =>
    O.problem(c, 503, "Linked accounts are not available.", {
      code: "identity_unavailable",
    });

  return O.orgFactory
    .createApp()
    .get("/people/:personId/api-keys", r1("listApiKeys"), O.selfOnlyMw, (c) =>
      c.json({ apiKeys: [], nextCursor: null }, 200),
    )
    .post(
      "/people/:personId/api-keys",
      r1("createApiKey", 201),
      O.selfOnlyMw,
      (c) =>
        O.problem(
          c,
          501,
          "Personal API keys are not enabled on this deployment.",
          {
            code: "api_keys_unavailable",
          },
        ),
    )
    .delete(
      "/people/:personId/api-keys/:apiKeyId",
      r1("deleteApiKey", 204),
      O.selfOnlyMw,
      (c) =>
        O.problem(c, 404, "API key not found.", { code: "api_key_not_found" }),
    )
    .get("/people/:personId/sessions", r2("listSessions"), O.selfOnlyMw, (c) =>
      c.json({ sessions: [], nextCursor: null }, 200),
    )
    .delete(
      "/people/:personId/sessions/:sessionId",
      r2("deleteSession", 204),
      O.selfOnlyMw,
      (c) =>
        O.problem(c, 404, "Session not found.", { code: "session_not_found" }),
    )
    .get(
      "/people/:personId/linked-accounts",
      r3("listLinkedAccounts"),
      O.selfOnlyMw,
      async (c) => {
        if (!identity) return noIdentity(c);
        c.header("cache-control", "no-store");
        const links = await identity.identitiesFor(c.var.actor.id);
        return c.json(
          {
            linkedAccounts: links.map((l) => ({
              id: l.id,
              provider: l.provider,
              title: PROVIDERS[l.provider].title,
              handle: l.handle,
              status: l.status,
              createdAt: l.createdAt.toISOString(),
            })),
            nextCursor: null,
          },
          200,
        );
      },
    )
    .post(
      "/people/:personId/linked-accounts/link",
      r3("linkAccount"),
      O.selfOnlyMw,
      async (c) => {
        if (!identity) return noIdentity(c);
        const body = await O.readJsonObject(c);
        c.header("cache-control", "no-store");
        if (body?.provider === "slack") {
          if (!slackLinking) {
            return O.problem(
              c,
              404,
              "That account type cannot be linked here.",
              {
                code: "identity_provider_unavailable",
              },
            );
          }
          const { code, expiresAt } = await identity.issueChallenge(
            c.var.actor.id,
            "slack",
          );
          return c.json(
            {
              provider: "slack" as const,
              code,
              expiresAt: expiresAt.toISOString(),
              instruction: PROVIDERS.slack.instruction?.(code) ?? "",
            },
            200,
          );
        }
        if (body?.provider === "github") {
          if (!githubConfig) {
            return O.problem(
              c,
              404,
              "That account type cannot be linked here.",
              {
                code: "identity_provider_unavailable",
              },
            );
          }
          const authorizationUrl = githubAuthorizationUrl({
            clientId: githubConfig.clientId,
            redirectUri: githubRedirectUri(githubConfig.publicUrl),
            state: await sealGithubState(
              c.var.actor.id,
              githubConfig.encryptionKey,
            ),
          });
          return c.json({ provider: "github" as const, authorizationUrl }, 200);
        }
        return O.problem(
          c,
          400,
          "Choose a supported provider (slack or github).",
          {
            code: "identity_invalid_request",
          },
        );
      },
    )
    .delete(
      "/people/:personId/linked-accounts/:linkedAccountId",
      r3("deleteLinkedAccount", 204),
      O.selfOnlyMw,
      async (c) => {
        if (!identity) return noIdentity(c);
        const id = c.req.param("linkedAccountId");
        const removed = await identity.unlink(c.var.actor.id, id);
        if (!removed) {
          return O.problem(c, 404, "Linked account not found.", {
            code: "identity_link_not_found",
          });
        }
        if (auditStore) {
          await recordAuditEvent(auditStore, {
            eventType: "identity.unlinked",
            targetType: "identity_link",
            targetId: id,
            actorUserId: c.var.actor.id,
            payload: { actor: c.var.actor.id, provider: removed.provider },
          });
        }
        return c.body(null, 204);
      },
    );
}

export type PeopleAccountRoutes = ReturnType<typeof createPeopleAccountRoutes>;
