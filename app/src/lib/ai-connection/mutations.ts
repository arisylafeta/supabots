import type { QueryClient } from "@tanstack/react-query";
import { getAiConnection, replaceAiConnection } from "@/lib/api/domains/models";
import { invMut, once } from "@/lib/api/every-page";
import type { AiConnection, AiConnectionInput } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { desktopKeys } from "@/lib/desktop/queries";
import { modelKeys } from "@/lib/models/queries";
import { prepareAiConnection, settleAiConnection } from "./desktop";
import { aiConnectionKeys } from "./queries";

export type ConnectPhase = "starting" | "checking" | "finishing";
export type ConnectVariables = {
  input: AiConnectionInput;
  desktop: boolean;
  onPhase?: (phase: ConnectPhase) => void;
};
export type Connected = {
  connection: AiConnection;
  desktopProblem: string | null;
};

const settle = (c: AiConnection) =>
  c.provider && c.login
    ? settleAiConnection({
        provider: c.provider,
        login: c.login,
        model: c.model,
        endpointHost: c.endpointHost,
      })
    : undefined;

/** Switch the AI connection in place (including Desktop engine prepare/settle). */
export async function connectAi({
  input,
  desktop,
  onPhase,
}: ConnectVariables): Promise<Connected> {
  try {
    if (desktop && input.login === "plan") {
      onPhase?.("starting");
      await prepareAiConnection(input.provider, input.login);
    }
    onPhase?.("checking");
    const connection = await replaceAiConnection(
      organizationId(),
      input,
      once(),
      { fallback: "Couldn't change the AI connection. Try again." },
    );
    let desktopProblem: string | null = null;
    if (desktop && connection.provider && connection.login) {
      onPhase?.("finishing");
      try {
        await settle(connection);
      } catch (error) {
        desktopProblem =
          error instanceof Error
            ? error.message
            : "Supabots Desktop couldn't finish the switch.";
      }
    }
    return { connection, desktopProblem };
  } catch (error) {
    if (desktop)
      await getAiConnection(organizationId())
        .then(settle)
        .catch(() => {});
    throw error;
  }
}

export const connectAiMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [aiConnectionKeys.all, modelKeys.all, desktopKeys.aiConnection],
    (v: ConnectVariables) => connectAi(v),
  );
