import { Hono } from "hono";
import type { AppVariables } from "../auth/guards";
import {
  type ModelAnswerSchema,
  type ModelCompleter,
  ModelNotConfiguredError,
} from "../routing/model";

export class PolicyTranslationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PolicyTranslationError";
  }
}

export async function ask(
  complete: ModelCompleter,
  prompt: string,
  options: {
    schema: ModelAnswerSchema;
    signal: AbortSignal | undefined;
    unreachable?: string;
  },
): Promise<string> {
  try {
    return await complete(prompt, options.signal, { schema: options.schema });
  } catch (error) {
    if (error instanceof ModelNotConfiguredError) throw error;
    throw new PolicyTranslationError(
      options.unreachable ?? "Couldn't reach the model to translate this rule.",
    );
  }
}

export function createPolicyTranslateRoutes(_options?: unknown) {
  return new Hono<{ Variables: AppVariables }>().all("*", (c) =>
    c.json(
      { error: "Natural-language policy translation has been removed." },
      410,
    ),
  );
}
