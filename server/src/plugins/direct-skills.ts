import { scanSkillContent } from "@openbot/shared/skill-scanner";
import type { AppVariables } from "../auth/guards";
import { currentEdition } from "../edition";
import {
  buildPluginContext,
  type DirectOutcome,
  type DirectPluginDeps,
} from "./direct-context";
import {
  MAX_GITHUB_SKILL_BYTES,
  MAX_SKILL_SUMMARY_CHARS,
  MAX_SKILL_TITLE_CHARS,
} from "./skill-marketplace-routes";
import { PluginRefusedError, SkillOwnershipConflictError } from "./store";

export function createDirectPluginSkillsService(deps: DirectPluginDeps) {
  const ctx = buildPluginContext(deps);
  const { store, actorEmail, skillActor, skillRefusal } = ctx;

  async function upsertSkill(
    actor: AppVariables["actor"],
    slug: string,
    body: {
      title?: unknown;
      summary?: unknown;
      instructions?: unknown;
      tools?: unknown;
      global?: unknown;
    },
  ): Promise<
    DirectOutcome<{ skills: Awaited<ReturnType<typeof store.listSkills>> }>
  > {
    if (
      typeof slug !== "string" ||
      typeof body.title !== "string" ||
      !body.title.trim() ||
      typeof body.instructions !== "string" ||
      !body.instructions.trim()
    ) {
      return {
        ok: false,
        status: 400,
        error: "A slug, a title and instructions are required.",
      };
    }
    if (!/^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/.test(slug)) {
      return {
        ok: false,
        status: 400,
        error: "A slug is lower-case letters, numbers and hyphens.",
      };
    }
    if (body.summary !== undefined && typeof body.summary !== "string") {
      return {
        ok: false,
        status: 400,
        error: "A summary is text when it is present.",
      };
    }
    const sa = skillActor({ var: { actor } });
    if (body.global === true && !sa.isAdmin) {
      return {
        ok: false,
        status: 403,
        error: "Only an admin can write a skill for everyone.",
      };
    }
    const refusal = await skillRefusal({ var: { actor } }, slug);
    if (refusal) return { ok: false, status: 403, error: refusal };
    if (body.global !== undefined && typeof body.global !== "boolean") {
      return {
        ok: false,
        status: 400,
        error: "Global must be true or false when it is present.",
      };
    }
    if (
      body.tools !== undefined &&
      (!Array.isArray(body.tools) ||
        body.tools.some((ref) => typeof ref !== "string" || !ref.trim()))
    ) {
      return {
        ok: false,
        status: 400,
        error: "Tools are a list of serverId/toolName references.",
      };
    }
    const tools = Array.isArray(body.tools)
      ? (body.tools as string[]).map((ref) => ref.trim())
      : undefined;
    const forEverybody =
      body.global === true && currentEdition() !== "personal";
    const trimmedTitle = body.title.trim();
    const trimmedSummary = (body.summary ?? "").trim();
    const trimmedInstructions = body.instructions.trim();
    if (trimmedTitle.length > MAX_SKILL_TITLE_CHARS) {
      return {
        ok: false,
        status: 400,
        error: `A title must be at most ${MAX_SKILL_TITLE_CHARS} characters.`,
      };
    }
    if (trimmedSummary.length > MAX_SKILL_SUMMARY_CHARS) {
      return {
        ok: false,
        status: 400,
        error: `A summary must be at most ${MAX_SKILL_SUMMARY_CHARS} characters.`,
      };
    }
    if (
      new TextEncoder().encode(trimmedInstructions).byteLength >
      MAX_GITHUB_SKILL_BYTES
    ) {
      return {
        ok: false,
        status: 413,
        error: "Skill instructions exceed the 64 KiB limit.",
      };
    }
    const scan = scanSkillContent(
      `${trimmedTitle}\n${trimmedSummary}\n${trimmedInstructions}`,
    );
    if (scan.status === "blocked") {
      const reasons = scan.findings
        .filter((f) => f.severity === "block")
        .map((f) => f.message)
        .join(" ");
      return {
        ok: false,
        status: 400,
        error: `Skill blocked by security scanner. ${reasons}`.trim(),
        extra: { scan },
      };
    }
    try {
      await store.installSkill({
        slug,
        title: trimmedTitle,
        summary: body.summary ?? "",
        instructions: trimmedInstructions,
        ownerUserId: forEverybody ? null : sa.id,
        allowAnyOwner: sa.isAdmin,
        ...(tools === undefined ? {} : { tools }),
        by: actorEmail({ var: { actor } }),
      });
    } catch (error) {
      if (error instanceof SkillOwnershipConflictError) {
        return { ok: false, status: 403, error: error.message };
      }
      if (error instanceof PluginRefusedError) {
        return { ok: false, status: 400, error: error.message };
      }
      throw error;
    }
    return { ok: true, data: { skills: await store.listSkills(sa) } };
  }

  async function deleteSkill(
    actor: AppVariables["actor"],
    slug: string,
  ): Promise<DirectOutcome<null>> {
    const refusal = await skillRefusal({ var: { actor } }, slug);
    if (refusal) return { ok: false, status: 403, error: refusal };
    await store.uninstallSkill(slug, actorEmail({ var: { actor } }));
    return { ok: true, data: null, status: 204 };
  }

  return { upsertSkill, deleteSkill };
}
