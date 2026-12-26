import { DEFAULT_ATTACHMENT_LIMITS } from "@openbot/shared/attachments";
import type { z } from "zod";
import { orgFactory, tagOp } from "../org";
import * as S from "../schemas";

type DeploymentDto = z.infer<typeof S.deploymentSchema>;
const route = tagOp("Organization settings");

export interface DeploymentRouteDeps {
  config: {
    edition: "team" | "personal";
    singleUser: boolean;
    generativeUi: boolean;
    selfHostBanner: boolean;
    transcription?: unknown;
    voice?: unknown;
    runtime: { durableHistory: boolean };
    auth?: { google?: unknown; microsoft?: unknown; okta?: unknown };
    computer?: { provider: string };
  };
  isSsoRequired?: () => boolean;
  identityProviders?: { list(): Promise<readonly unknown[]> };
  computerGateway?: unknown;
  agentProfileStore?: unknown;
}

/** Public `/deployment` route (1 chained route), queried before sign-in. */
export function createDeploymentRoutes(deps: DeploymentRouteDeps) {
  return orgFactory
    .createApp()
    .get(
      "/deployment",
      route("getDeployment", { requiresAuth: false, res: S.deploymentSchema }),
      async (c) => {
        const { config, identityProviders } = deps;
        const hasComputer = Boolean(deps.computerGateway);
        const authProviders = (["google", "microsoft", "okta"] as const).filter(
          (p) => Boolean(config.auth?.[p]),
        );
        const isolatedBots =
          hasComputer &&
          (config.computer?.provider === "docker" ||
            config.computer?.provider === "sandbox");
        const payload: DeploymentDto = {
          edition: config.edition,
          localEvaluation: config.singleUser,
          generativeUi: config.generativeUi,
          selfHostBanner:
            config.edition === "personal" ? false : config.selfHostBanner,
          transcription: Boolean(config.transcription),
          voice: Boolean(config.voice),
          durableHistory: config.runtime.durableHistory,
          authProviders,
          ssoConfigured: ((await identityProviders?.list()) ?? []).length > 0,
          ssoRequired: deps.isSsoRequired?.() === true,
          builtInBots: Boolean(deps.agentProfileStore),
          isolatedBots,
          botComputers: hasComputer,
          attachmentLimits: { ...DEFAULT_ATTACHMENT_LIMITS },
          api: ["v2"],
        };
        return c.json(payload, 200);
      },
    );
}

export type DeploymentRoutes = ReturnType<typeof createDeploymentRoutes>;
