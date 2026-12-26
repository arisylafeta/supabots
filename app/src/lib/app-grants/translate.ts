import { translateBotGrants } from "@/lib/api/domains/bot-grants";
import { once } from "@/lib/api/every-page";
import type { BotGrantCheck, BotGrantTranslation } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";

export type GrantActionProblem = { action: string; message: string };
export type GrantSetCheck =
  | { ok: true }
  | { ok: false; error: string; problems: GrantActionProblem[] };
export type AppGrantTranslation = Omit<BotGrantTranslation, "check"> & {
  check: GrantSetCheck;
};

/** Description in, actions out (writes nothing, caches nothing). */
export async function translateAppGrants(v: {
  agentId: string;
  app: string;
  text: string;
}): Promise<AppGrantTranslation> {
  const translation = await translateBotGrants(
    organizationId(),
    v.agentId,
    { appId: v.app, text: v.text },
    once(),
    {
      fallback:
        "Couldn't choose the actions. Try again, or turn them on by hand.",
    },
  );
  return { ...translation, check: grantSetCheckOf(translation.check) };
}

export const grantSetCheckOf = (check: BotGrantCheck): GrantSetCheck =>
  check.ok
    ? { ok: true }
    : { ok: false, error: check.error ?? "", problems: check.problems ?? [] };
