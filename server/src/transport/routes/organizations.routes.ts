import { z } from "zod";
import { exportAuditCsv } from "../../audit/export";
import { AuditQueryError, auditQueryFromUrl } from "../../audit/query";
import { recordAuditEvent } from "../../audit/sink";
import {
  changePersonRole,
  listPeoplePage,
  setPersonAccess,
} from "../../people/store";
import type { TransportDeps } from "../deps";
import * as O from "../org";
import * as S from "../schemas";

const route = O.tagOp("Organizations");
const rAud = O.tagOp("Audit events");
const rIdp = O.tagOp("Identity providers");
const orgWrap = S.wrapSchema("organization", S.organizationSchema);
const memberWrap = S.wrapSchema("member", S.orgMemberSchema);
const orgInvSchema = z.object({ id: S.s, email: S.s, role: S.s });
const orgInvPage = S.pageSchema("invitations", orgInvSchema);
const auditVocabRes = z.object({
  bots: S.sa,
  people: S.sa,
  apps: S.sa,
  tools: S.sa,
  rules: S.sa,
});
const askAuditReq = z.object({ question: S.s.min(1), timeZone: S.so });
const A = "/audit-events";
const I = "/identity-providers";
const EMPTY_CSV =
  "id,createdAt,eventType,actorUserId,initiatorKind,initiatorId,targetType,targetId,decisionAllowed,decisionRule,bot,payload\n";
const nonEmpty = (v: unknown) =>
  typeof v === "string" && v.trim().length > 0 ? v : null;

const mapMember = (
  p: {
    id: string;
    email: string;
    name?: string | null;
    image?: string | null;
    role?: string;
    lastSignedInAt?: string | null;
  },
  actorId: string,
) => ({
  id: p.id,
  email: p.email,
  name: p.name ?? null,
  image: p.image ?? null,
  role: O.toPersonRole(p.role ?? "member"),
  removable: p.id !== actorId,
  assignableRoles: ["admin", "member"],
  joinedAt: p.lastSignedInAt ?? O.EPOCH_ISO,
});

/** Org-scoped profile, members, invitations, audit events & identity providers (14 chained routes). */
export function createOrganizationsRoutes(deps: TransportDeps) {
  const {
    config,
    peopleStore,
    auditReader,
    auditStore,
    identityProviders,
    auth,
  } = deps;
  const noSso = (c: O.OrgContext) =>
    O.unavail(
      c,
      "Single sign-on is not configured on this deployment.",
      "identity_providers_not_configured",
    );
  const singleUserPage = (actor: O.OrgEnv["Variables"]["actor"]) => ({
    members: [
      mapMember(
        { ...actor, image: null, lastSignedInAt: O.EPOCH_ISO },
        actor.id,
      ),
    ],
    nextCursor: null,
  });
  const runAudit = async <R>(c: O.OrgContext, fn: () => Promise<R>) => {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof AuditQueryError)
        return O.badRequest(c, error.message);
      throw error;
    }
  };
  const csvHeaders = (filename: string, extra?: Record<string, string>) => ({
    "content-type": "text/csv; charset=utf-8",
    "content-disposition": `attachment; filename="${filename}"`,
    "cache-control": "private, no-store",
    ...extra,
  });

  return O.orgFactory
    .createApp()
    .patch(
      "/profile",
      route("updateOrganization", S.updateOrgInputSchema, orgWrap),
      O.adminOnly("Only an admin can update organization profile."),
      async (c) => {
        const body = await O.readJsonObject(c);
        if (body?.name !== undefined && typeof body.name !== "string")
          return O.badRequest(c, "Organization name must be a string.");
        const personal = config.edition === "personal";
        const name =
          typeof body?.name === "string" && body.name.trim()
            ? body.name.trim()
            : personal
              ? "Personal"
              : "Workspace";
        return c.json(
          {
            organization: {
              id: O.DEFAULT_ORGANIZATION_ID,
              slug: O.DEFAULT_ORGANIZATION_ID,
              name,
              personal,
              role: O.toPersonRole(c.var.actor.role),
              active: true,
            },
          },
          200,
        );
      },
    )
    .get(
      "/members",
      route.list("listOrganizationMembers", "members", S.orgMemberSchema),
      async (c) => {
        const denied = O.requireOrgAdmin(c);
        if (denied)
          return config.singleUser
            ? c.json(singleUserPage(c.var.actor), 200)
            : denied;
        if (!peopleStore)
          return config.singleUser
            ? c.json(singleUserPage(c.var.actor), 200)
            : O.problem(c, 503, "People are not available.");
        const res = await listPeoplePage(peopleStore, new URL(c.req.url));
        return res.ok
          ? c.json(
              {
                members: res.page.people.map((p) =>
                  mapMember(p, c.var.actor.id),
                ),
                nextCursor: res.page.nextCursor ?? null,
              },
              200,
            )
          : O.problem(c, res.status, res.error);
      },
    )
    .patch(
      "/members/:personId",
      route(
        "updateOrganizationMember",
        S.updateOrgMemberInputSchema,
        memberWrap,
      ),
      O.adminOnly(),
      async (c) => {
        const body = await O.readJsonObject(c);
        if (typeof body?.role !== "string")
          return O.badRequest(c, "Send a role to assign.");
        const res = await changePersonRole(
          peopleStore,
          auditStore,
          c.var.actor.id,
          c.req.param("personId"),
          body.role === "admin" || body.role === "owner" ? "admin" : "user",
        );
        return res.ok
          ? c.json({ member: mapMember(res.person, c.var.actor.id) }, 200)
          : O.problem(c, res.status, res.error);
      },
    )
    .delete(
      "/members/:personId",
      route("removeOrganizationMember", 204),
      O.adminOnly(),
      async (c) => {
        const res = await setPersonAccess(
          peopleStore,
          auditStore,
          c.var.actor.id,
          c.req.param("personId"),
          true,
        );
        return res.ok ? c.body(null, 204) : O.problem(c, res.status, res.error);
      },
    )
    .get(
      "/invitations",
      route.list("listOrganizationInvitations", orgInvPage),
      (c) =>
        O.page(c, "invitations", [] as Array<z.infer<typeof orgInvSchema>>),
    )
    .post(
      "/invitations",
      route(
        "createOrganizationInvitation",
        201,
        S.createInvitationInputSchema,
        orgInvSchema,
      ),
      (c) =>
        O.problem(
          c,
          501,
          "Organization invitations are not enabled on this deployment.",
          "invitations_unavailable",
        ),
    )
    .delete(
      "/invitations/:invitationId",
      route("cancelOrganizationInvitation", 204),
      (c) => O.notFound(c, "Invitation not found.", "invitation_not_found"),
    )
    .get(
      A,
      rAud.list("listAuditEvents", "auditEvents", S.auditEventSchema),
      O.adminOnly("Only an admin can read the audit trail."),
      (c) =>
        !auditReader
          ? O.page(c, "auditEvents", [])
          : runAudit(c, async () => {
              const url = new URL(c.req.url);
              url.searchParams.delete("format");
              const p = await auditReader.list(auditQueryFromUrl(url));
              c.header("cache-control", "private, no-store");
              return c.json(
                {
                  auditEvents: Array.isArray(p.events) ? p.events : [],
                  nextCursor: p.nextCursor ?? null,
                },
                200,
              );
            }),
    )
    .get(
      `${A}/export`,
      rAud("exportAuditEvents", { responseContentType: "text/csv", res: S.s }),
      O.adminOnly("Only an admin can export the audit trail."),
      (c) =>
        !auditReader
          ? c.body(EMPTY_CSV, 200, csvHeaders("audit-events.csv"))
          : runAudit(c, async () => {
              const url = new URL(c.req.url);
              url.searchParams.delete("cursor");
              url.searchParams.delete("limit");
              const exp = await exportAuditCsv(
                auditReader,
                auditStore,
                c.var.actor.id,
                auditQueryFromUrl(url),
              );
              return c.body(
                exp.csv,
                200,
                csvHeaders(
                  exp.filename,
                  exp.truncated
                    ? { "openbot-export-truncated": String(exp.rows) }
                    : undefined,
                ),
              );
            }),
    )
    .get(
      `${A}/vocabulary`,
      rAud("getAuditEventVocabulary", auditVocabRes),
      O.adminOnly("Only an admin can read the audit trail."),
      (c) =>
        c.json({ bots: [], people: [], apps: [], tools: [], rules: [] }, 200),
    )
    .post(
      `${A}/ask`,
      rAud("askAuditEvents", askAuditReq, S.rec),
      O.adminOnly("Only an admin can ask about the audit trail."),
      (c) =>
        O.unavail(
          c,
          "Asking the audit trail is not configured on this deployment.",
          "audit_ask_not_configured",
        ),
    )
    .get(
      I,
      rIdp.list(
        "listIdentityProviders",
        "identityProviders",
        S.identityProviderSchema,
      ),
      O.adminOnly("Only an admin can see identity providers."),
      async (c) => {
        if (!identityProviders) return O.page(c, "identityProviders", []);
        c.header("cache-control", "private, no-store");
        return O.page(
          c,
          "identityProviders",
          (await identityProviders.list()).map((p) => ({
            id: p.providerId,
            issuer: p.issuer,
            domain: p.domain,
            protocol: p.protocol,
            registeredBy: p.registeredBy ?? null,
          })),
        );
      },
    )
    .post(
      I,
      rIdp(
        "createIdentityProvider",
        201,
        S.createIdentityProviderInputSchema,
        S.wrapSchema("identityProvider", S.identityProviderSchema),
      ),
      O.adminOnly("Only an admin can add an identity provider."),
      async (c) => {
        const raw = (await O.readJsonObject(c)) ?? {};
        const proto = raw.protocol;
        const [id, domain, issuer] = [
          nonEmpty(raw.id),
          nonEmpty(raw.domain),
          nonEmpty(raw.issuer),
        ];
        const cfg =
          proto === "saml" && nonEmpty(raw.entryPoint) && nonEmpty(raw.metadata)
            ? {
                samlConfig: {
                  entryPoint: nonEmpty(raw.entryPoint),
                  idpMetadata: { metadata: nonEmpty(raw.metadata) },
                },
              }
            : proto === "oidc" &&
                nonEmpty(raw.clientId) &&
                nonEmpty(raw.clientSecret)
              ? {
                  oidcConfig: {
                    clientId: nonEmpty(raw.clientId),
                    clientSecret: nonEmpty(raw.clientSecret),
                  },
                }
              : null;
        if (!id || !domain || !issuer || !cfg)
          return O.badRequest(
            c,
            "Supply a valid SAML or OIDC identity provider.",
            "invalid_request",
          );
        if (!auth) return noSso(c);
        const headers = new Headers({ "content-type": "application/json" });
        for (const h of ["cookie", "authorization"] as const) {
          const v = c.req.header(h);
          if (v) headers.set(h, v);
        }
        const res = await auth.handler(
          new Request(`${new URL(c.req.url).origin}/api/auth/sso/register`, {
            method: "POST",
            headers,
            body: JSON.stringify({ providerId: id, domain, issuer, ...cfg }),
          }),
        );
        if (res.status >= 400) return O.toProblemResponse(c, res);
        if (auditStore)
          await recordAuditEvent(auditStore, {
            eventType: "identity_provider.registered",
            targetType: "identity_provider",
            targetId: id,
            actorUserId: c.var.actor.id,
            payload: { providerId: id, domain, protocol: proto },
          }).catch(() => {});
        const created = (await res.json().catch(() => null)) as {
          providerId?: string;
          issuer?: string;
          domain?: string;
          userId?: string | null;
          samlConfig?: unknown;
        } | null;
        const identityProvider = {
          id: typeof created?.providerId === "string" ? created.providerId : id,
          issuer: typeof created?.issuer === "string" ? created.issuer : issuer,
          domain: typeof created?.domain === "string" ? created.domain : domain,
          protocol: created?.samlConfig
            ? ("saml" as const)
            : (proto as "saml" | "oidc"),
          registeredBy:
            typeof created?.userId === "string"
              ? created.userId
              : c.var.actor.id,
        };
        const org = O.seg(c.var.organizationId ?? O.DEFAULT_ORGANIZATION_ID);
        c.header(
          "location",
          `/api/v2/organizations/${org}${I}/${O.seg(identityProvider.id)}`,
        );
        c.header("cache-control", "private, no-store");
        return c.json({ identityProvider }, 201);
      },
    )
    .delete(
      `${I}/:identityProviderId`,
      rIdp("deleteIdentityProvider", 204),
      O.adminOnly("Only an admin can remove an identity provider."),
      async (c) => {
        if (!identityProviders) return noSso(c);
        const id = c.req.param("identityProviderId");
        if (!(await identityProviders.remove(id)))
          return O.notFound(
            c,
            "There is no such provider.",
            "identity_provider_not_found",
          );
        if (auditStore)
          await recordAuditEvent(auditStore, {
            eventType: "identity_provider.removed",
            targetType: "identity_provider",
            targetId: id,
            actorUserId: c.var.actor.id,
            payload: { removedBy: c.var.actor.email },
          });
        return c.body(null, 204);
      },
    );
}

export type OrganizationsRoutes = ReturnType<typeof createOrganizationsRoutes>;
