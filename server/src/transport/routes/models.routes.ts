import * as O from "../org";

const r1 = O.tagOp("Models");
const r2 = O.tagOp("Linked accounts");

const LINKED_TITLES: Record<string, string> = {
  slack: "Slack",
  github: "GitHub",
};

export interface ModelChoicesPort {
  read(userId: string, conversationId: string): Promise<unknown>;
  save(
    userId: string,
    conversationId: string,
    pick: { model: string | null; effort: string | null },
  ): Promise<unknown>;
}

export interface ModelsRouteDeps {
  config: { githubApp?: unknown; publicUrl?: string };
  identity?: unknown;
  hasGithubIdentityCallback?: boolean;
  coworker?: {
    delivery?: { hasSlackIdentity?: boolean };
    models?: { read(): Promise<unknown>; available(): Promise<unknown> };
    modelChoices?: ModelChoicesPort;
  };
}

/** Org-scoped Models, Model Choices, AI Connection & Linked Account Providers routes (6 chained routes). */
export function createModelsRoutes(deps: ModelsRouteDeps) {
  const slackLinking = Boolean(deps.coworker?.delivery?.hasSlackIdentity);
  const githubLinking = Boolean(
    deps.hasGithubIdentityCallback &&
      deps.config.githubApp &&
      deps.config.publicUrl,
  );

  async function runChoice(
    c: Parameters<typeof O.readJsonObject>[0],
    fn: (choices: ModelChoicesPort) => Promise<unknown>,
  ) {
    const choices = deps.coworker?.modelChoices;
    if (!choices) return O.problem(c, 503, "Model selection is not available.");
    try {
      return c.json(await fn(choices), 200);
    } catch (error) {
      const status = O.namedErrorStatus(error, "ModelChoiceError");
      if (status !== null && error instanceof Error)
        return O.problem(c, status, error.message);
      throw error;
    }
  }

  return O.orgFactory
    .createApp()
    .get("/model-catalogue", r1("getModelCatalogue"), async (c) => {
      const cat = deps.coworker?.models;
      if (!cat) return O.problem(c, 503, "Model catalogue is not available.");
      const viewAll = c.req.query("view") === "all";
      if (viewAll) {
        const denied = O.requireOrgAdmin(
          c,
          "Only an admin can view all models.",
        );
        if (denied) return denied;
      }
      const data = (
        viewAll ? await cat.available() : await cat.read()
      ) as Record<string, unknown>;
      const models = Array.isArray(data.models) ? data.models : [];
      const choosable =
        typeof data.choosable === "boolean"
          ? data.choosable
          : models.length > 1;
      const listed =
        typeof data.listed === "boolean"
          ? data.listed
          : choosable || models.length > 1;
      return c.json({ ...data, choosable, listed }, 200);
    })
    .get(
      "/people/:personId/model-choices/:conversationId",
      r1("getModelChoice"),
      O.selfOnlyMw,
      (c) =>
        runChoice(c, (ch) =>
          ch.read(c.var.actor.id, c.req.param("conversationId") ?? ""),
        ),
    )
    .put(
      "/people/:personId/model-choices/:conversationId",
      r1("replaceModelChoice"),
      O.selfOnlyMw,
      async (c) => {
        const body = await O.readJsonObject(c);
        const picked = body?.model;
        const effort = body?.effort ?? null;
        if (picked !== null && (typeof picked !== "string" || !picked.trim()))
          return O.problem(c, 400, "Send a model id, or null for the default.");
        if (effort !== null && (typeof effort !== "string" || !effort.trim()))
          return O.problem(
            c,
            400,
            "Send an effort, or null for the model's own.",
          );
        return runChoice(c, (ch) =>
          ch.save(c.var.actor.id, c.req.param("conversationId") ?? "", {
            model: picked === null ? null : picked.trim(),
            effort: effort === null ? null : effort.trim().toLowerCase(),
          }),
        );
      },
    )
    .get(
      "/ai-connection",
      r1("getAiConnection"),
      O.adminOnly("Only an admin can view AI connection settings."),
      async (c) => {
        const cat = deps.coworker?.models
          ? ((await deps.coworker.models.read().catch(() => null)) as {
              provider?: string | null;
              default?: string | null;
            } | null)
          : null;
        const provider = cat?.provider ?? null;
        const model = cat?.default ?? null;
        const ready = Boolean(provider && model);
        return c.json(
          {
            provider,
            login: null,
            model,
            endpointHost: null,
            keySet: ready,
            ready,
            source: "environment" as const,
            editable: false,
            saved: [],
            changedAt: null,
          },
          200,
        );
      },
    )
    .put("/ai-connection", r1("replaceAiConnection"), (c) =>
      O.problem(
        c,
        501,
        "AI connection is configured via deployment environment variables.",
        {
          code: "ai_connection_not_editable",
        },
      ),
    )
    .get("/linked-account-providers", r2("listLinkedAccountProviders"), (c) => {
      if (!deps.identity) {
        return c.json({ linkedAccountProviders: [], nextCursor: null }, 200);
      }
      const enabled = Object.entries({
        slack: slackLinking,
        github: githubLinking,
      })
        .filter(([, on]) => on)
        .map(([id]) => ({ id, title: LINKED_TITLES[id] ?? id }));
      return c.json({ linkedAccountProviders: enabled, nextCursor: null }, 200);
    });
}

export type ModelsRoutes = ReturnType<typeof createModelsRoutes>;
