import { z } from "zod";

/** Pure Zod 4 shared transport DTO primitives (ZERO db/drizzle/node imports). */
export const s = z.string();
export const sn = s.nullable();
export const so = s.optional();
export const sno = sn.optional();
export const b = z.boolean();
export const bo = b.optional();
export const n = z.number();
export const no = n.optional();
export const sa = z.array(s);
export const rec = z.record(s, z.unknown());
export const cursorQuerySchema = z.object({
  cursor: so,
  limit: z.union([s, n]).optional(),
});
export const pageSchema = <K extends string, T extends z.ZodType>(
  key: K,
  item: T,
) =>
  z.object({ [key]: z.array(item), nextCursor: sn } as Record<
    K,
    z.ZodArray<T>
  > & { nextCursor: z.ZodNullable<z.ZodString> });
export const wrapSchema = <K extends string, T extends z.ZodType>(
  key: K,
  item: T,
) => z.object({ [key]: item } as Record<K, T>);

export const cancelledSchema = z.object({ cancelled: b });
export const enabledSchema = z.object({ enabled: b });
export const teamsListSchema = z.object({ teams: sa });
export const ts = { createdAt: s, updatedAt: s };
export const roleEnum = z.enum(["admin", "member"]);
export const notifyEnum = z.enum(["all", "needs_input", "none"]);
export const idpProtoEnum = z.enum(["saml", "oidc"]);
export const transportEnum = z.enum(["push", "slack", "teams", "sms"]);
export const actionKindSchema = z.enum([
  "deleting",
  "sending",
  "sharing",
  "publishing",
  "payments",
  "credentials",
  "security_settings",
]);
export const ruleBehaviourSchema = z.enum([
  "allow",
  "pre_approved",
  "ask",
  "hand_off",
]);
export const hostCmdPolicySchema = z.enum(["ask", "allow", "never"]);
export const sharedAppsAfterChangeSchema = z.object({
  approved: z.array(z.object({ serverId: s, title: s })),
  needsApproval: z.array(z.object({ serverId: s, title: s })),
});
