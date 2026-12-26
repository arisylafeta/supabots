import type { AuditReader } from "../../audit/events";
import { exportAuditCsv } from "../../audit/export";
import { AuditQueryError, auditQueryFromUrl } from "../../audit/query";
import { type AuditStore, recordAuditEvent } from "../../audit/sink";
import type { IdentityProviderStore } from "../../auth/identity-provider-store";
import * as O from "../org";

const r1 = O.tagOp("Audit events");
const r2 = O.tagOp("Identity providers");
const A = "/audit-events";
const I = "/identity-providers";
const EMPTY_AUDIT_CSV =
  "id,createdAt,eventType,actorUserId,initiatorKind,initiatorId,targetType,targetId,decisionAllowed,decisionRule,bot,payload\n";
const nonEmpty = (v: unknown) =>
  typeof v === "string" && v.trim().length > 0 ? v : null;

export interface AuditIdpRouteDeps {
  auditReader?: AuditReader;
  auditStore?: AuditStore;
  identityProviders?: IdentityProviderStore;
  auth?: { handler: (req: Request) => Response | Promise<Response> };
}

/** Org-scoped Audit Events & Identity Providers routes (7 chained routes). */
export function createAuditIdpRoutes(deps: AuditIdpRouteDeps) {
  const { auditReader, auditStore, identityProviders, auth } = deps;
  const noSso = (c: O.OrgContext) =>
    O.unavail(
      c,
      "Single sign-on is not configured on this deployment.",
      "identity_providers_not_configured",
    );
  const runAudit = async <R>(c: O.OrgContext, fn: () => Promise<R>) => {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof AuditQueryError)
        return O.problem(c, 400, error.message);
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
    .get(
      A,
      r1("listAuditEvents"),
      O.adminOnly("Only an admin can read the audit trail."),
      (c) =>
        !auditReader
          ? c.json({ auditEvents: [], nextCursor: null }, 200)
          : runAudit(c, async () => {
              const url = new URL(c.req.url);
              url.searchParams.delete("format");
              const page = await auditReader.list(auditQueryFromUrl(url));
              c.header("cache-control", "private, no-store");
              const auditEvents = Array.isArray(page.events) ? page.events : [];
              return c.json(
                { auditEvents, nextCursor: page.nextCursor ?? null },
                200,
              );
            }),
    )
    .get(
      `${A}/export`,
      r1("exportAuditEvents"),
      O.adminOnly("Only an admin can export the audit trail."),
      (c) =>
        !auditReader
          ? c.body(EMPTY_AUDIT_CSV, 200, csvHeaders("audit-events.csv"))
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
              const extra = exp.truncated
                ? { "openbot-export-truncated": String(exp.rows) }
                : undefined;
              return c.body(exp.csv, 200, csvHeaders(exp.filename, extra));
            }),
    )
    .get(
      `${A}/vocabulary`,
      r1("getAuditEventVocabulary"),
      O.adminOnly("Only an admin can read the audit trail."),
      (c) =>
        c.json({ bots: [], people: [], apps: [], tools: [], rules: [] }, 200),
    )
    .post(
      `${A}/ask`,
      r1("askAuditEvents"),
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
      r2("listIdentityProviders"),
      O.adminOnly("Only an admin can see identity providers."),
      async (c) => {
        if (!identityProviders)
          return c.json({ identityProviders: [], nextCursor: null }, 200);
        const list = (await identityProviders.list()).map((p) => ({
          id: p.providerId,
          issuer: p.issuer,
          domain: p.domain,
          protocol: p.protocol,
          registeredBy: p.registeredBy ?? null,
        }));
        c.header("cache-control", "private, no-store");
        return c.json({ identityProviders: list, nextCursor: null }, 200);
      },
    )
    .post(
      I,
      r2("createIdentityProvider", 201),
      O.adminOnly("Only an admin can add an identity provider."),
      async (c) => {
        const raw = (await O.readJsonObject(c)) ?? {};
        const protocol = raw.protocol;
        const [id, domain, issuer] = [
          nonEmpty(raw.id),
          nonEmpty(raw.domain),
          nonEmpty(raw.issuer),
        ];
        let cfg: Record<string, unknown> | null = null;
        if (protocol === "saml") {
          const [entryPoint, metadata] = [
            nonEmpty(raw.entryPoint),
            nonEmpty(raw.metadata),
          ];
          if (entryPoint && metadata)
            cfg = { samlConfig: { entryPoint, idpMetadata: { metadata } } };
        } else if (protocol === "oidc") {
          const [clientId, clientSecret] = [
            nonEmpty(raw.clientId),
            nonEmpty(raw.clientSecret),
          ];
          if (clientId && clientSecret)
            cfg = { oidcConfig: { clientId, clientSecret } };
        }
        if (
          !id ||
          !domain ||
          !issuer ||
          !cfg ||
          (protocol !== "saml" && protocol !== "oidc")
        )
          return O.problem(
            c,
            400,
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
            payload: { providerId: id, domain, protocol },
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
          protocol: created?.samlConfig ? ("saml" as const) : protocol,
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
      r2("deleteIdentityProvider", 204),
      O.adminOnly("Only an admin can remove an identity provider."),
      async (c) => {
        if (!identityProviders) return noSso(c);
        const id = c.req.param("identityProviderId");
        if (!(await identityProviders.remove(id)))
          return O.problem(
            c,
            404,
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

export type AuditIdpRoutes = ReturnType<typeof createAuditIdpRoutes>;
