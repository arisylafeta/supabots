import { z } from "zod";
import type { AuditStore } from "../../audit/sink";
import type { OnboardingStore } from "../../people/onboarding";
import type { ProfileStore } from "../../people/profile";
import {
  changePersonRole,
  listPeoplePage,
  type PeopleStore,
  setPersonAccess,
} from "../../people/store";
import * as O from "../org";

const route = O.tagOp("People");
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

export interface PeopleRouteDeps {
  config: { version?: string };
  peopleStore?: PeopleStore;
  profileStore?: ProfileStore;
  onboardingStore?: OnboardingStore;
  auditStore?: AuditStore;
}

/** Org-scoped `/people/*` profile, role & access management routes (5 chained routes). */
export function createPeopleRoutes(deps: PeopleRouteDeps) {
  const { config, peopleStore, profileStore, onboardingStore, auditStore } =
    deps;

  async function readSelfPerson(actor: O.OrgEnv["Variables"]["actor"]) {
    const profile = profileStore ? await profileStore.read(actor.id) : {};
    const onboarding = onboardingStore
      ? await onboardingStore.status(actor.id)
      : null;
    return mapPerson({ ...actor, ...profile, onboarding });
  }

  const toggleAccess =
    (revoked: boolean) => async (c: Parameters<typeof O.problem>[0]) => {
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
      route("listPeople", {
        querySchema: z.object({
          search: z.string().optional(),
          cursor: z.string().optional(),
          limit: z.string().optional(),
        }),
      }),
      O.adminOnly(),
      async (c) => {
        const res = await listPeoplePage(peopleStore, new URL(c.req.url));
        return res.ok
          ? c.json(
              {
                people: res.page.people.map(mapPerson),
                nextCursor: res.page.nextCursor ?? null,
              },
              200,
            )
          : O.problem(c, res.status, res.error);
      },
    )
    .get("/people/:personId", route("getPerson"), async (c) => {
      const rawId = c.req.param("personId");
      if (rawId === "me" || rawId === c.var.actor.id) {
        return c.json(
          {
            person: await readSelfPerson(c.var.actor),
            openbotVersion: config.version ?? null,
          },
          200,
        );
      }
      const denied = O.requireOrgAdmin(c);
      if (denied) return denied;
      if (!peopleStore) return O.problem(c, 503, "People are not available.");
      const found = (await peopleStore.list({ limit: 200 })).people.find(
        (p) => p.id === rawId,
      );
      return found
        ? c.json({ person: mapPerson(found), openbotVersion: null }, 200)
        : O.problem(c, 404, "Person not found.", { code: "person_not_found" });
    })
    .patch("/people/:personId", route("updatePerson"), async (c) => {
      const actor = c.var.actor;
      const rawId = c.req.param("personId");
      const targetId = rawId === "me" ? actor.id : rawId;
      const body = await O.readJsonObject(c);
      if (!body || (body.name === undefined && body.role === undefined))
        return O.problem(c, 400, "Send name or role to update.");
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
          return O.problem(
            c,
            400,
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
          return O.problem(c, 400, "A role of admin or user is required.");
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
        : O.problem(c, 404, "Person not found.", { code: "person_not_found" });
    })
    .post(
      "/people/:personId/revoke-access",
      route("revokePersonAccess"),
      O.adminOnly(),
      toggleAccess(true),
    )
    .post(
      "/people/:personId/restore-access",
      route("restorePersonAccess"),
      O.adminOnly(),
      toggleAccess(false),
    );
}

export type PeopleRoutes = ReturnType<typeof createPeopleRoutes>;
