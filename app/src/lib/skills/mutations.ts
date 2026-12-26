import type { QueryClient } from "@tanstack/react-query";
import { deleteSkill, replaceSkill } from "@/lib/api/domains/skills";
import { invMut, once } from "@/lib/api/every-page";
import { organizationId } from "@/lib/api/request";
import { pluginKeys } from "@/lib/plugins/queries";

/** A skill as the API takes it, under its slug. */
export type SkillInput = {
  slug: string;
  title: string;
  summary?: string;
  instructions: string;
  /** Make a new skill the organization's. Only an admin may; rewriting one keeps whose it is. */
  global?: boolean;
  /**
   * The tools this skill says it needs, as `<appId>/<toolName>` refs.
   *
   * Sent on every save, including empty, because a save replaces the set rather than merging into
   * it: an empty list is how a skill stops asking for anything.
   */
  tools: string[];
};

/**
 * Write a skill, or rewrite one.
 *
 * One write for both: the slug is the identity, so saving under an existing one replaces it. The
 * fallback names saving rather than creating for that reason.
 */
export const saveSkillMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [pluginKeys.all],
    (input: SkillInput): Promise<unknown> =>
      replaceSkill(
        organizationId(),
        input.slug,
        {
          title: input.title,
          summary: input.summary ?? "",
          instructions: input.instructions,
          tools: input.tools,
          forEveryone: input.global === true,
        },
        once(),
        // The server refuses for reasons a form cannot check (e.g. an owned slug).
        { fallback: "Couldn't save the skill." },
      ),
    "settled",
  );

export const removeSkillMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [pluginKeys.all],
    async (slug: string) => {
      await deleteSkill(organizationId(), slug, once(), {
        fallback: "Couldn't delete the skill.",
      });
    },
    "settled",
  );
