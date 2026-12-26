import { z } from "zod";
import { recordAuditEvent } from "../../audit/sink";
import {
  githubAuthorizationUrl,
  githubRedirectUri,
  sealGithubState,
} from "../../identity/github-oauth";
import { PROVIDERS } from "../../identity/providers";
import {
  changePersonRole,
  listPeoplePage,
  setPersonAccess,
} from "../../people/store";
import type { TransportDeps } from "../deps";
import * as O from "../org";
import * as S from "../schemas";

const route = O.tagOp("People");
const rKey = O.tagOp("API keys");
const rSes = O.tagOp("Sessions");
const rLnk = O.tagOp("Linked accounts");
const P = "/people/:personId";
const profilePatchSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
});

type RawPerson = {
  id: string;
  email: string;
  name?: string | null;
  image?: string | null;
  roles?: string[];
  role?: string;
  needsName?: boolean;
  onboarding?: unknown;
  providers?: string[];
  lastSignedInAt?: string | null;
  revoked?: boolean;
  configuredAdmin?: boolean;
};

export const mapPerson = (raw: RawPerson) => ({
  id: raw.id,
  email: raw.email,
  name: raw.name ?? null,
  image: raw.image ?? null,
  role: raw.roles
    ? O.toPersonRole(raw.roles)
    : O.toPersonRole(raw.role ?? "member"),
  needsName: typeof raw.needsName === "boolean" ? raw.needsName : false,
  onboarding: raw.onboarding ?? null,
  providers: Array.isArray(raw.providers) ? raw.providers : [],
  lastSignedInAt: raw.lastSignedInAt ?? null,
  revoked: Boolean(raw.revoked),
  configuredAdmin: Boolean(raw.configuredAdmin),
});

/** Org-scoped People, API Keys, Sessions & Linked Accounts routes (13 chained routes). */
export function createPeopleRoutes(deps: TransportDeps) {
  const {
    config,
    peopleStore,
    profileStore,
    onboardingStore,
    auditStore,
    identity,
    hasGithubIdentityCallback,
    coworker,
  } = deps;
  const slackLinking = Boolean(coworker?.delivery?.hasSlackIdentity);
  const githubConfig =
    hasGithubIdentityCallback && config.githubApp && config.publicUrl
      ? {
          clientId: config.githubApp.clientId,
          publicUrl: config.publicUrl,
          encryptionKey: config.keyEncryptionKey,
        }
      : undefined;
  const noIdentity = (c: O.OrgContext) =>
    O.unavail(c, "Linked accounts are not available.", "identity_unavailable");

  async function readSelfPerson(actor: O.OrgEnv["Variables"]["actor"]) {
    const profile = profileStore ? await profileStore.read(actor.id) : {};
    const onboarding = onboardingStore
      ? await onboardingStore.status(actor.id)
      : null;
    return mapPerson({ ...actor, ...profile, onboarding });
  }

  const toggleAccess = (revoked: boolean) => async (c: O.OrgContext) => {
    const res = await setPersonAccess(
      peopleStore,
      auditStore,
      c.var.actor.id,
      c.req.param("personId") ?? "",
      revoked,
    );
    return res.ok
      ? c.json({ person: mapPerson(res.person) }, 200)
      : O.problem(c, res.status, res.error);
  };

  return O.orgFactory
    .createApp()
    .get(
      "/people",
      route.list(
        "listPeople",
        "people",
        S.personSchema,
        S.cursorQuerySchema.extend({ search: S.so }),
      ),
      O.adminOnly(),
      async (c) => {
        const res = await listPeoplePage(peopleStore, new URL(c.req.url));
        return res.ok
          ? O.page(
              c,
              "people",
              res.page.people.map(mapPerson),
              res.page.nextCursor ?? null,
            )
          : O.problem(c, res.status, res.error);
      },
    )
    .get(P, route("getPerson", S.getPersonResSchema), async (c) => {
      const rawId = c.req.param("personId");
      if (rawId === "me" || rawId === c.var.actor.id)
        return c.json(
          {
            person: await readSelfPerson(c.var.actor),
            openbotVersion: config.version ?? null,
          },
          200,
        );
      const denied = O.requireOrgAdmin(c);
      if (denied) return denied;
      if (!peopleStore) return O.problem(c, 503, "People are not available.");
      const found = (await peopleStore.list({ limit: 200 })).people.find(
        (p) => p.id === rawId,
      );
      return found
        ? c.json({ person: mapPerson(found), openbotVersion: null }, 200)
        : O.notFound(c, "Person not found.", "person_not_found");
    })
    .patch(
      P,
      route("updatePerson", S.updatePersonInputSchema, S.personResponseSchema),
      async (c) => {
        const actor = c.var.actor;
        const rawId = c.req.param("personId");
        const targetId = rawId === "me" ? actor.id : rawId;
        const body = await O.readJsonObject(c);
        if (!body || (body.name === undefined && body.role === undefined))
          return O.badRequest(c, "Send name or role to update.");
        if (body.name !== undefined) {
          if (targetId !== actor.id)
            return O.problem(
              c,
              403,
              "You can only update your own display name.",
            );
          if (!profileStore)
            return O.problem(c, 503, "Profile settings are not available.");
          const parsed = profilePatchSchema.safeParse({ name: body.name });
          if (!parsed.success)
            return O.badRequest(
              c,
              "Enter a name between 1 and 100 characters.",
            );
          await profileStore.save(actor.id, parsed.data.name);
        }
        if (body.role !== undefined) {
          const denied = O.requireOrgAdmin(c);
          if (denied) return denied;
          const v1Role =
            body.role === "admin" || body.role === "owner"
              ? "admin"
              : body.role === "member" || body.role === "user"
                ? "user"
                : null;
          if (!v1Role)
            return O.badRequest(c, "A role of admin or user is required.");
          const res = await changePersonRole(
            peopleStore,
            auditStore,
            actor.id,
            targetId,
            v1Role,
          );
          if (!res.ok) return O.problem(c, res.status, res.error);
          if (body.name === undefined)
            return c.json({ person: mapPerson(res.person) }, 200);
        }
        if (targetId === actor.id)
          return c.json({ person: await readSelfPerson(actor) }, 200);
        if (!peopleStore) return O.problem(c, 503, "People are not available.");
        const found = await peopleStore.find(targetId);
        return found
          ? c.json({ person: mapPerson(found) }, 200)
          : O.notFound(c, "Person not found.", "person_not_found");
      },
    )
    .post(
      `${P}/revoke-access`,
      route("revokePersonAccess", S.personResponseSchema),
      O.adminOnly(),
      toggleAccess(true),
    )
    .post(
      `${P}/restore-access`,
      route("restorePersonAccess", S.personResponseSchema),
      O.adminOnly(),
      toggleAccess(false),
    )
    .get(`${P}/api-keys`, rKey("listApiKeys"), O.selfOnlyMw, (c) =>
      O.page(c, "apiKeys", []),
    )
    .post(`${P}/api-keys`, rKey("createApiKey", 201), O.selfOnlyMw, (c) =>
      O.notAvailable(
        c,
        "Personal API keys are not enabled on this deployment.",
        "api_keys_unavailable",
      ),
    )
    .delete(
      `${P}/api-keys/:apiKeyId`,
      rKey("deleteApiKey", 204),
      O.selfOnlyMw,
      (c) => O.notFound(c, "API key not found.", "api_key_not_found"),
    )
    .get(`${P}/sessions`, rSes("listSessions"), O.selfOnlyMw, (c) =>
      O.page(c, "sessions", []),
    )
    .delete(
      `${P}/sessions/:sessionId`,
      rSes("deleteSession", 204),
      O.selfOnlyMw,
      (c) => O.notFound(c, "Session not found.", "session_not_found"),
    )
    .get(
      `${P}/linked-accounts`,
      rLnk("listLinkedAccounts"),
      O.selfOnlyMw,
      async (c) => {
        if (!identity) return noIdentity(c);
        c.header("cache-control", "no-store");
        const links = await identity.identitiesFor(c.var.actor.id);
        return O.page(
          c,
          "linkedAccounts",
          links.map((l) => ({
            id: l.id,
            provider: l.provider,
            title: PROVIDERS[l.provider].title,
            handle: l.handle,
            status: l.status,
            createdAt: l.createdAt.toISOString(),
          })),
        );
      },
    )
    .post(
      `${P}/linked-accounts/link`,
      rLnk("linkAccount"),
      O.selfOnlyMw,
      async (c) => {
        if (!identity) return noIdentity(c);
        const body = await O.readJsonObject(c);
        c.header("cache-control", "no-store");
        if (body?.provider === "slack") {
          if (!slackLinking)
            return O.notFound(
              c,
              "That account type cannot be linked here.",
              "identity_provider_unavailable",
            );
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
          if (!githubConfig)
            return O.notFound(
              c,
              "That account type cannot be linked here.",
              "identity_provider_unavailable",
            );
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
        return O.badRequest(
          c,
          "Choose a supported provider (slack or github).",
          "identity_invalid_request",
        );
      },
    )
    .delete(
      `${P}/linked-accounts/:linkedAccountId`,
      rLnk("deleteLinkedAccount", 204),
      O.selfOnlyMw,
      async (c) => {
        if (!identity) return noIdentity(c);
        const id = c.req.param("linkedAccountId");
        const removed = await identity.unlink(c.var.actor.id, id);
        if (!removed)
          return O.notFound(
            c,
            "Linked account not found.",
            "identity_link_not_found",
          );
        if (auditStore)
          await recordAuditEvent(auditStore, {
            eventType: "identity.unlinked",
            targetType: "identity_link",
            targetId: id,
            actorUserId: c.var.actor.id,
            payload: { actor: c.var.actor.id, provider: removed.provider },
          });
        return c.body(null, 204);
      },
    );
}

export type PeopleRoutes = ReturnType<typeof createPeopleRoutes>;
