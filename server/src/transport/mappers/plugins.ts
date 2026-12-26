import type { AgentProfileStore } from "../../agents/profile-store";
import type { AuditStore } from "../../audit/sink";
import type { PeopleStore } from "../../people/store";
import type { BrokerProvider } from "../../plugins/access";
import type { AccountModeSwitch } from "../../plugins/account-mode";
import type { AppAccess } from "../../plugins/app-access";
import type { ComposioBroker } from "../../plugins/broker";
import type {
  DirectOutcome,
  DirectPluginDeps,
} from "../../plugins/direct-context";
import type { AppAccessRequestRecord } from "../../plugins/plugin-store/app-access";
import type { SharedUseStore } from "../../plugins/shared-use-store";
import type {
  PluginStore,
  ServerRecord,
  SkillRecord,
} from "../../plugins/store";
import { type OrgContext, problem, toProblemResponse, unavail } from "../org";

export type RawServer = ServerRecord;
export type RawSkill = SkillRecord;
export type RawAppAccess = AppAccess;
export type RawAccessRequest = AppAccessRequestRecord;
export type RawGranted = Awaited<ReturnType<PluginStore["listForAgent"]>>;
export interface PluginTransportDeps {
  config: { keyEncryptionKey: string; publicUrl?: string; appUrl?: string };
  pluginStore?: PluginStore;
  agentProfileStore?: Pick<AgentProfileStore, "get">;
  peopleStore?: Pick<PeopleStore, "find">;
  composio?: { broker: ComposioBroker; provider: BrokerProvider };
  auditStore?: AuditStore;
  coworker?: { shared?: { modes: AccountModeSwitch; use: SharedUseStore } };
}
export type BotGrant = {
  id: string;
  kind: "action" | "skill" | "bot";
  ref: string;
  action: {
    appId: string;
    name: string;
    description: string;
    destructive: boolean;
    read: boolean;
  } | null;
  skill: { slug: string; title: string; summary: string } | null;
};

export const TEAMS_UNAVAILABLE =
  "Teams aren't available in this edition of Supabots, so nothing can be granted to one.";
export const appsUnconfigured = (c: OrgContext) =>
  unavail(c, "Apps aren't set up on this Supabots.", "apps_not_configured");
export const sharedUnconfigured = (c: OrgContext) =>
  unavail(
    c,
    "Shared app accounts aren't set up on this Supabots.",
    "shared_use_not_configured",
  );

export function buildDirectPluginDeps(
  deps: PluginTransportDeps,
): DirectPluginDeps | null {
  if (!deps.pluginStore) return null;
  const profiles = deps.agentProfileStore;
  return {
    store: deps.pluginStore,
    canUseBot: profiles
      ? async (actor, botId) => (await profiles.get(actor, botId)) !== null
      : async () => true,
    connect: {
      encryptionKey: deps.config.keyEncryptionKey,
      personHasAccess: async (userId) => {
        const p = deps.peopleStore
          ? await deps.peopleStore.find(userId)
          : undefined;
        return p !== undefined && !p.revoked;
      },
      botsMayCallBack: true,
      publicUrl: deps.config.publicUrl,
      appUrl: deps.config.appUrl,
    },
    composio: deps.composio,
    shared: deps.coworker?.shared,
  };
}

export function brokeredToolkit(url: string): string | null {
  const m = /^([a-z][a-z0-9+.-]*):\/\/(.+)$/i.exec(url);
  return !m || /^https?$/i.test(m[1] ?? "") ? null : (m[2] ?? null);
}

const appSource = (s: RawServer): "catalogue" | "address" | "directory" =>
  s.provenance === "first-party"
    ? "catalogue"
    : brokeredToolkit(s.url) !== null
      ? "directory"
      : "address";

const connectsWith = (s: RawServer) =>
  appSource(s) !== "directory"
    ? null
    : s.authScheme === null
      ? ("unreadable" as const)
      : /^(none|no_auth|no-auth)$/i.test(s.authScheme)
        ? ("nothing" as const)
        : /oauth|consent/i.test(s.authScheme)
          ? ("sign-in" as const)
          : ("key" as const);

type MappedAppTool = {
  name: string;
  ref: string;
  description: string;
  effect: "read" | "write";
  destructive: boolean;
  grantedTo: string[];
  ownerGrantedTo?: string[];
};

export function mapApp(s: RawServer) {
  const source = appSource(s);
  const toolkit = source === "directory" ? brokeredToolkit(s.url) : null;
  const vendor: string | null = s.vendor ?? null;
  return {
    id: s.id,
    title: s.title,
    source,
    directoryEntryId:
      source === "catalogue"
        ? `catalogue:${s.id}`
        : toolkit
          ? `directory:${toolkit}`
          : null,
    address: source === "address" ? s.url : null,
    logo: s.logo ?? null,
    vendor,
    summary: s.summary ?? "",
    docsUrl: s.docsUrl ?? "",
    connectsWith: connectsWith(s),
    hasCredential: Boolean(s.hasCredential),
    dynamicClient: Boolean(s.dynamicClient),
    signIn: Boolean(s.signIn),
    entraScope: s.entraScope ?? null,
    accountMode: s.accountMode ?? null,
    sharedAccountConnected: Boolean(s.sharedVendorConnected),
    sharedOnly: Boolean(s.sharedOnly),
    ownerGrants: s.ownerGrants ?? "admin",
    ownerGrantsChosen: s.ownerGrantsChosen ?? null,
    addedBy: s.addedBy ?? null,
    toolsRefreshedAt: s.toolsRefreshedAt ?? null,
    lastError: s.lastError ?? null,
    skippedTools: s.skippedTools ?? [],
    tools: (s.tools ?? []).map(
      (t): MappedAppTool => ({
        name: t.name,
        ref: t.ref,
        description: t.description ?? "",
        effect: t.effect,
        destructive: Boolean(t.destructive),
        grantedTo: t.grantedTo ?? [],
        ownerGrantedTo: t.ownerGrantedTo ?? [],
      }),
    ),
    withdrawn: (s.withdrawn ?? []).map((g) => ({
      ref: g.ref,
      name: g.name,
      grantedTo: g.grantedTo ?? [],
    })),
  };
}

export const mapSkill = (skill: RawSkill, c: OrgContext) => ({
  slug: skill.slug,
  title: skill.title,
  summary: skill.summary ?? "",
  instructions: skill.instructions ?? "",
  tools: skill.tools ?? [],
  ownerId: skill.ownerUserId ?? null,
  botIds: skill.grantedTo ?? [],
  usableOnYourBots:
    c.var.actor.role === "admin" || skill.ownerUserId === c.var.actor.id,
});

export const mapBotApp = (a: RawAppAccess) => ({
  id: a.key,
  title: a.displayName,
  logo: a.logo ?? null,
  source:
    a.provider === "catalogue"
      ? ("catalogue" as const)
      : a.provider === "custom"
        ? ("address" as const)
        : ("directory" as const),
  account: a.account,
  connect: a.connect ?? null,
  state: a.state,
  unavailable:
    a.unavailable === "composio_unconfigured"
      ? ("directory_unavailable" as const)
      : (a.unavailable ?? null),
  accountHolder: a.accountHolder ?? null,
  asksFirst: Boolean(a.asksFirst),
  granted: Boolean(a.granted),
  ownerGrants: a.ownerGrants,
  givenByOwner: Boolean(a.givenByOwner),
  needsConnect: Boolean(a.needsConnect),
  connectedAt: a.connectedAt ?? null,
  requestKind: a.requestKind ?? null,
  pendingRequest: a.request ?? null,
});

export const mapAccessRequest = (r: RawAccessRequest) => ({
  id: r.id,
  appId: r.appKey,
  appTitle: r.appTitle,
  kind: r.kind,
  status: r.status,
  botId: r.agentId ?? null,
  botName: r.botName ?? null,
  requestedBy: r.requestedBy,
  requesterEmail: r.requesterEmail ?? null,
  requesterName: r.requesterName ?? null,
  createdAt: r.createdAt,
  resolvedAt: r.resolvedAt ?? null,
  resolvedBy: r.resolvedBy ?? null,
});

export const mapApprovalAnswer = (d: {
  request: RawAccessRequest;
  enabled?: boolean;
  granted?: string[];
}) => ({
  appAccessRequest: mapAccessRequest(d.request),
  enabled: Boolean(d.enabled),
  granted: d.granted ?? [],
});

export const mapGrants = (data: RawGranted): BotGrant[] => [
  ...(data.tools ?? []).map((t): BotGrant => {
    const i = t.ref.indexOf("/");
    return {
      id:
        i === -1
          ? `action:${t.ref}:`
          : `action:${t.ref.slice(0, i)}:${t.ref.slice(i + 1)}`,
      kind: "action",
      ref: t.ref,
      action: {
        appId: t.ref.split("/")[0] ?? "",
        name: t.toolName,
        description: t.description ?? "",
        destructive: Boolean(t.destructive),
        read: Boolean(t.read),
      },
      skill: null,
    };
  }),
  ...(data.skills ?? []).map(
    (s): BotGrant => ({
      id: `skill:${s.slug}`,
      kind: "skill",
      ref: s.slug,
      action: null,
      skill: { slug: s.slug, title: s.title, summary: s.summary ?? "" },
    }),
  ),
];

export function parseGrantId(grantId: string): {
  kind: "mcp" | "skill" | "bot";
  ref: string;
  v2Kind: BotGrant["kind"];
} | null {
  const colon = grantId.indexOf(":");
  const prefix = colon === -1 ? "" : grantId.slice(0, colon);
  const rest = colon === -1 ? "" : grantId.slice(colon + 1);
  if (!rest) return null;
  if (prefix === "skill" || prefix === "bot")
    return { kind: prefix, ref: rest, v2Kind: prefix };
  const inner = prefix === "action" ? rest.indexOf(":") : -1;
  return inner > 0
    ? {
        kind: "mcp",
        ref: `${rest.slice(0, inner)}/${rest.slice(inner + 1)}`,
        v2Kind: "action",
      }
    : null;
}

export const outcomeError = (
  c: OrgContext,
  o: Extract<DirectOutcome<unknown>, { ok: false }>,
) =>
  problem(c, o.status, o.error, {
    ...(o.code ? { code: o.code } : {}),
    ...(o.extra ? { extra: o.extra } : {}),
  });

export async function forwardResponse<T, R>(
  c: OrgContext,
  res: Response,
  mapper: (data: T) => R,
  status: 200 | 201 = 200,
) {
  return res.status >= 400
    ? toProblemResponse(c, res)
    : c.json(mapper((await res.json()) as T), status);
}
