import * as H from "../hc-client";
import type * as M from "../models";

export const deleteSkill = H.d1("/skills");
export const getSkillTeamGrants = H.g1<M.SkillTeamGrants>(
  "/skills",
  "/team-grants",
);
export const listSkills = H.q0<M.SkillPage>("/skills");
export const replaceSkill = H.u1<M.SkillInput, M.Skill>("/skills");
export const replaceSkillTeamGrants = H.u1<
  M.SkillTeamGrantsInput,
  M.SkillTeamGrants
>("/skills", "/team-grants");
