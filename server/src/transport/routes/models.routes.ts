import { z } from "zod";
import * as O from "../org";
import type {
  AiConnectionDto,
  ModelCatalogueDto,
  ModelChoiceDto,
} from "../schemas";
import * as S from "../schemas";

const r1 = O.tagOp("Models");
const r2 = O.tagOp("Linked accounts");
const viewQuery = z.object({ view: z.enum(["offered", "all"]).optional() });
const LINKED_TITLES = { slack: "Slack", github: "GitHub" } as const;

export type ModelCatalogueSource = Omit<
  ModelCatalogueDto,
  "choosable" | "listed"
> & { choosable?: boolean; listed?: boolean };

export interface ModelChoicesPort {
  read(userId: string, conversationId: string): Promise<ModelChoiceDto>;
  save(
    userId: string,
    conversationId: string,
    pick: { model: string | null; effort: string | null },
  ): Promise<ModelChoiceDto>;
}

export interface ModelsRouteDeps {
  config: { githubApp?: unknown; publicUrl?: string };
  identity?: unknown;
  hasGithubIdentityCallback?: boolean;
  coworker?: {
    delivery?: { hasSlackIdentity?: boolean };
    models?: {
      read(): Promise<ModelCatalogueSource>;
      available(): Promise<ModelCatalogueSource>;
    };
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
    c: O.OrgContext,
    fn: (choices: ModelChoicesPort) => Promise<ModelChoiceDto>,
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
    .get(
      "/model-catalogue",
      r1.list("getModelCatalogue", S.modelCatalogueSchema, viewQuery),
      async (c) => {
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
        const data = viewAll ? await cat.available() : await cat.read();
        const models = Array.isArray(data.models) ? data.models : [];
        const choosable = data.choosable ?? models.length > 1;
        return c.json(
          {
            provider: data.provider,
            source: data.source,
            exposure: data.exposure,
            default: data.default,
            models,
            choosable,
            listed: data.listed ?? (choosable || models.length > 1),
          },
          200,
        );
      },
    )
    .get(
      "/people/:personId/model-choices/:conversationId",
      r1("getModelChoice", S.modelChoiceSchema),
      O.selfOnlyMw,
      (c) =>
        runChoice(c, (ch) =>
          ch.read(c.var.actor.id, c.req.param("conversationId") ?? ""),
        ),
    )
    .put(
      "/people/:personId/model-choices/:conversationId",
      r1(
        "replaceModelChoice",
        S.replaceModelChoiceInputSchema,
        S.modelChoiceSchema,
      ),
      O.selfOnlyMw,
      async (c) => {
        const body = await O.readJsonObject(c);
        const [picked, effort] = [body?.model, body?.effort ?? null];
        if (picked !== null && (typeof picked !== "string" || !picked.trim()))
          return O.badRequest(c, "Send a model id, or null for the default.");
        if (effort !== null && (typeof effort !== "string" || !effort.trim()))
          return O.badRequest(
            c,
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
      r1("getAiConnection", S.aiConnectionSchema),
      O.adminOnly("Only an admin can view AI connection settings."),
      async (c) => {
        const cat = await deps.coworker?.models?.read().catch(() => null);
        const parsed = S.aiConnectionProviderSchema.safeParse(cat?.provider);
        const model = cat?.default ?? null;
        const ready = Boolean(cat?.provider && model);
        const payload: AiConnectionDto = {
          provider: parsed.success ? parsed.data : null,
          login: null,
          model,
          endpointHost: null,
          keySet: ready,
          ready,
          source: "environment",
          editable: false,
          saved: [],
          changedAt: null,
        };
        return c.json(payload, 200);
      },
    )
    .put(
      "/ai-connection",
      r1(
        "replaceAiConnection",
        S.aiConnectionInputSchema,
        S.aiConnectionSchema,
      ),
      (c) =>
        O.problem(
          c,
          501,
          "AI connection is configured via deployment environment variables.",
          "ai_connection_not_editable",
        ),
    )
    .get(
      "/linked-account-providers",
      r2.list(
        "listLinkedAccountProviders",
        "linkedAccountProviders",
        S.linkedAccountProviderSchema,
      ),
      (c) => {
        const ids: Array<"slack" | "github"> = deps.identity
          ? [
              ...(slackLinking ? (["slack"] as const) : []),
              ...(githubLinking ? (["github"] as const) : []),
            ]
          : [];
        return O.page(
          c,
          "linkedAccountProviders",
          ids.map((id) => ({ id, title: LINKED_TITLES[id] })),
        );
      },
    );
}

export type ModelsRoutes = ReturnType<typeof createModelsRoutes>;
