import { MAX_NOTICES, NOTICE_ID_PATTERN } from "@openbot/shared/notices";
import { currentSkinId, SKIN_IDS } from "@openbot/shared/user-preferences";
import { z } from "zod";
import { type AuditStore, recordAuditEvent } from "../../audit/sink";
import * as O from "../org";

const route = O.tagOp("People");
const INSTRUCTIONS_LIMIT = 4000;
const onboardingRes = z.object({
  onboarding: z
    .object({ step: z.number(), completedAt: z.string().nullable() })
    .nullable(),
});
const advanceOnboardingReq = z.object({ step: z.number().int().min(0) });
const instructionsSchema = z.object({ instructions: z.string() });
const preferencesRes = z.object({
  messageListEmphasis: z.enum(["agent", "thread"]).optional(),
  selfHostBannerDismissed: z.boolean().optional(),
  narration: z.enum(["on", "off"]).optional(),
  skin: z.enum(SKIN_IDS).optional(),
  proactive: z.enum(["on", "off"]).optional(),
  dismissedNotices: z.array(z.string()).optional(),
});

const preferencesPatchSchema = z
  .strictObject({
    messageListEmphasis: z.enum(["agent", "thread"]).optional(),
    selfHostBannerDismissed: z.boolean().optional(),
    narration: z.enum(["on", "off"]).optional(),
    skin: z.string().transform(currentSkinId).pipe(z.enum(SKIN_IDS)).optional(),
    proactive: z.enum(["on", "off"]).optional(),
    dismissedNotices: z
      .array(z.string().regex(NOTICE_ID_PATTERN))
      .min(1)
      .max(MAX_NOTICES)
      .optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0);

export interface PeoplePrefsRouteDeps {
  onboardingStore?: {
    status(userId: string): Promise<unknown>;
    setStep(userId: string, step: number): Promise<unknown>;
    complete(userId: string): Promise<unknown>;
  };
  userInstructions?: {
    read(userId: string): Promise<string | null>;
    write(userId: string, text: string): Promise<string>;
  };
  userPreferences?: {
    read(userId: string): Promise<Record<string, unknown>>;
    patch(
      userId: string,
      patch: Record<string, unknown>,
    ): Promise<Record<string, unknown>>;
  };
  auditStore?: AuditStore;
}

/** Org-scoped `/people/:personId/{onboarding,instructions,preferences}` routes (6 chained routes). */
export function createPeoplePrefsRoutes(deps: PeoplePrefsRouteDeps) {
  const { onboardingStore, userInstructions, userPreferences, auditStore } =
    deps;

  return O.orgFactory
    .createApp()
    .post(
      "/people/:personId/onboarding/advance",
      route("advanceOnboarding", advanceOnboardingReq, onboardingRes),
      O.selfOnlyMw,
      async (c) => {
        if (!onboardingStore)
          return O.problem(c, 503, "Onboarding is not available.");
        const step = (await O.readJsonObject(c))?.step;
        if (
          typeof step !== "number" ||
          !Number.isInteger(step) ||
          step < 0 ||
          step > 2_147_483_647
        ) {
          return O.badRequest(
            c,
            "Send the step to move to, or completed: true.",
          );
        }
        await onboardingStore.setStep(c.var.actor.id, step);
        return c.json(
          { onboarding: await onboardingStore.status(c.var.actor.id) },
          200,
        );
      },
    )
    .post(
      "/people/:personId/onboarding/complete",
      route("completeOnboarding", onboardingRes),
      O.selfOnlyMw,
      async (c) => {
        if (!onboardingStore)
          return O.problem(c, 503, "Onboarding is not available.");
        await onboardingStore.complete(c.var.actor.id);
        return c.json(
          { onboarding: await onboardingStore.status(c.var.actor.id) },
          200,
        );
      },
    )
    .get(
      "/people/:personId/instructions",
      route("getStandingInstructions", instructionsSchema),
      O.selfOnlyMw,
      async (c) => {
        if (!userInstructions)
          return O.problem(c, 503, "Standing instructions are not available.");
        return c.json(
          { instructions: (await userInstructions.read(c.var.actor.id)) ?? "" },
          200,
        );
      },
    )
    .patch(
      "/people/:personId/instructions",
      route(
        "updateStandingInstructions",
        instructionsSchema,
        instructionsSchema,
      ),
      O.selfOnlyMw,
      async (c) => {
        if (!userInstructions)
          return O.problem(c, 503, "Standing instructions are not available.");
        const body = await O.readJsonObject(c);
        if (typeof body?.instructions !== "string") {
          return O.badRequest(c, "Send the instructions to save.");
        }
        let saved: string;
        try {
          saved = await userInstructions.write(
            c.var.actor.id,
            body.instructions,
          );
        } catch (error) {
          if (O.isNamedError(error, "InstructionsTooLongError"))
            return O.badRequest(c, error.message);
          throw error;
        }
        if (auditStore) {
          await recordAuditEvent(auditStore, {
            eventType: "configuration.changed",
            targetType: "user_instructions",
            targetId: c.var.actor.id,
            actorUserId: c.var.actor.id,
            payload: {
              change:
                saved === "" ? "instructions_cleared" : "instructions_saved",
              characters: saved.length,
              limit: INSTRUCTIONS_LIMIT,
            },
          });
        }
        return c.json({ instructions: saved }, 200);
      },
    )
    .get(
      "/people/:personId/preferences",
      route("getPreferences", preferencesRes),
      O.selfOnlyMw,
      async (c) => {
        if (!userPreferences)
          return O.problem(c, 503, "User preferences are not available.");
        return c.json(await userPreferences.read(c.var.actor.id), 200);
      },
    )
    .patch(
      "/people/:personId/preferences",
      route("updatePreferences", preferencesPatchSchema, preferencesRes),
      O.selfOnlyMw,
      async (c) => {
        if (!userPreferences)
          return O.problem(c, 503, "User preferences are not available.");
        const parsed = preferencesPatchSchema.safeParse(
          await O.readJsonObject(c),
        );
        if (!parsed.success) {
          return O.problem(
            c,
            400,
            `Choose agent or thread for message list emphasis, true or false for the self-host banner, on or off for narration or check-ins, a list of notice ids to dismiss, or one of these skins: ${SKIN_IDS.join(", ")}.`,
          );
        }
        return c.json(
          await userPreferences.patch(c.var.actor.id, parsed.data),
          200,
        );
      },
    );
}

export type PeoplePrefsRoutes = ReturnType<typeof createPeoplePrefsRoutes>;
