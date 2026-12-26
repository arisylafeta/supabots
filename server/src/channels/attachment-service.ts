import {
  classifyAttachment,
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_FILE_BYTES,
  MAX_IMAGE_BYTES,
  namesNoFormat,
} from "@openbot/shared/attachments";
import { and, eq, exists, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { Database } from "../db/client";
import { attachments, channelMemberships, channels } from "../db/schema";
import { sniffMimeType } from "./attachment-mime";
import { isUuidShaped } from "./attachment-turn";

export const MAX_STAGED_ATTACHMENTS_PER_UPLOADER =
  4 * MAX_ATTACHMENTS_PER_MESSAGE;

export function contentDispositionFilename(name: string): string {
  const safe = Array.from(name, (c) => {
    const cp = c.codePointAt(0) ?? 0;
    return cp < 0x20 || cp === 0x7f ? "_" : c;
  }).join("");
  const quoted = Array.from(
    safe.replace(/\\/g, "\\\\").replace(/"/g, '\\"'),
    (c) => ((c.codePointAt(0) ?? 0) > 0xff ? "_" : c),
  ).join("");
  const ext = encodeURIComponent(safe).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `filename="${quoted}"; filename*=UTF-8''${ext}`;
}

const CACHE = "private, no-cache";
const LEGACY_GROUP = "legacy";
const utf8 = new TextEncoder();

export interface UploadedAttachment {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
}
export type AttachmentServiceResult<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly status: 400 | 403 | 404 | 409 | 413 | 415 | 503;
      readonly detail: string;
    };
export type AttachmentReadResult =
  | {
      readonly kind: "not_modified";
      readonly headers: Record<string, string>;
    }
  | {
      readonly kind: "head";
      readonly headers: Record<string, string>;
    }
  | {
      readonly kind: "body";
      readonly bytes: Uint8Array<ArrayBuffer>;
      readonly headers: Record<string, string>;
    }
  | {
      readonly kind: "error";
      readonly status: 404 | 503;
      readonly detail: string;
    };

export interface AttachmentService {
  upload(
    actorId: string,
    channelId: string,
    formData: FormData | null,
  ): Promise<AttachmentServiceResult<UploadedAttachment>>;
  read(
    actorId: string,
    id: string,
    options: { method: string; ifNoneMatch?: string },
  ): Promise<AttachmentReadResult>;
  remove(
    actorId: string,
    id: string,
  ): Promise<AttachmentServiceResult<{ deleted: true }>>;
}

const fail = (
  status: 400 | 403 | 404 | 409 | 413 | 415 | 503,
  detail: string,
): AttachmentServiceResult<never> => ({ ok: false, status, detail });
const readErr = (status: 404 | 503, detail: string): AttachmentReadResult => ({
  kind: "error",
  status,
  detail,
});
const mb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(0)}MB`;

function uploadGroupOf(formData: FormData): string {
  const v = formData.get("uploadGroup");
  return typeof v === "string" &&
    v.length > 0 &&
    v.length <= 128 &&
    !v.includes("\u0000")
    ? v
    : LEGACY_GROUP;
}

function withinFilenameLimit(name: string): string {
  if (utf8.encode(name).length <= 255) return name;
  let kept = "";
  let bytes = 0;
  for (const ch of name) {
    const size = utf8.encode(ch).length;
    if (bytes + size > 255) break;
    bytes += size;
    kept += ch;
  }
  return kept;
}

function ifNoneMatchHolds(header: string | undefined, etag: string): boolean {
  return Boolean(
    header
      ?.split(",")
      .map((c) => c.trim())
      .some((c) => c === "*" || c.replace(/^W\//, "") === etag),
  );
}

function attachmentHeaders(
  row: { name: string; mimeType: string },
  etag: string,
) {
  return {
    "Content-Type": row.mimeType,
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition":
      classifyAttachment(row.mimeType) === "image"
        ? "inline"
        : `attachment; ${contentDispositionFilename(row.name)}`,
    "Cache-Control": CACHE,
    ETag: etag,
  };
}

function isChannelMember(db: Database, actorId: string) {
  return exists(
    db
      .select({ member: sql`1` })
      .from(channelMemberships)
      .innerJoin(channels, eq(channels.id, channelMemberships.channelId))
      .where(
        and(
          eq(channelMemberships.channelId, attachments.channelId),
          eq(channelMemberships.userId, actorId),
          isNull(channels.deletedAt),
        ),
      ),
  );
}

function visibleToActor(db: Database, actorId: string, id: string) {
  return and(
    eq(attachments.id, id),
    isChannelMember(db, actorId),
    or(isNotNull(attachments.attachedAt), eq(attachments.uploadedBy, actorId)),
  );
}

function firstAttempt(rows: Iterable<Record<string, unknown>>) {
  for (const r of rows) {
    return {
      id: typeof r.id === "string" ? r.id : null,
      name: typeof r.name === "string" ? r.name : null,
      mimeType: typeof r.mimeType === "string" ? r.mimeType : null,
      sizeBytes: typeof r.sizeBytes === "number" ? r.sizeBytes : null,
      waiting: typeof r.waiting === "number" ? r.waiting : 0,
      held: typeof r.held === "number" ? r.held : 0,
      isMember: Boolean(r.isMember),
    };
  }
  return null;
}

export function createAttachmentService(database: Database): AttachmentService {
  const NOT_FOUND = readErr(404, "No such attachment.");
  const OPEN_FAIL = readErr(503, "Couldn't open that attachment. Try again.");

  return {
    async upload(actorId, channelId, formData) {
      const membership = await database
        .select({ id: channels.id })
        .from(channels)
        .innerJoin(
          channelMemberships,
          and(
            eq(channelMemberships.channelId, channels.id),
            eq(channelMemberships.userId, actorId),
          ),
        )
        .where(and(eq(channels.id, channelId), isNull(channels.deletedAt)))
        .catch(() => null);
      if (!membership)
        return fail(503, "Couldn't upload that file. Try again.");
      if (membership.length === 0)
        return fail(403, "You're not in this conversation.");
      if (!formData) {
        return fail(
          400,
          'Send the file as multipart form data under a "file" field.',
        );
      }
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return fail(400, 'Attach a file under the "file" field.');
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const mimeType = sniffMimeType(bytes, file.type);
      const kind = classifyAttachment(mimeType);
      const name = withinFilenameLimit(file.name);
      if (kind === "unsupported-image") {
        return fail(
          415,
          mimeType === "image/svg+xml"
            ? `'${name}' can't be attached. SVG files aren't accepted.`
            : `'${name}' can't be attached. Supabots can't read ${mimeType} images.`,
        );
      }
      if (kind === "unsupported") {
        const suffix = namesNoFormat(mimeType) ? "" : ` (${mimeType})`;
        return fail(
          415,
          `'${name}' isn't a file type Supabots can read${suffix}.`,
        );
      }
      if (kind === "image" && bytes.byteLength > MAX_IMAGE_BYTES) {
        return fail(
          413,
          `'${name}' is larger than the ${mb(MAX_IMAGE_BYTES)} limit for images.`,
        );
      }
      if (kind === "text" && bytes.byteLength > MAX_FILE_BYTES) {
        return fail(
          413,
          `'${name}' is larger than the ${mb(MAX_FILE_BYTES)} limit for files.`,
        );
      }

      const uploadGroup = uploadGroupOf(formData);
      const outcome = await database
        .transaction(async (tx) => {
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtext(${`attachment-cap-${actorId}`}))`,
          );
          const rawRows = await tx.execute(sql`
            with membership as (
              select channels.id from channels
              join channel_memberships on channel_memberships.channel_id = channels.id and channel_memberships.user_id = ${actorId}::text
              where channels.id = ${channelId}::text and channels.deleted_at is null
            ),
            staged as (
              select count(*)::int as waiting from attachments
              where attachments.channel_id = ${channelId}::text and attachments.uploaded_by = ${actorId}::text
                and attachments.upload_group = ${uploadGroup}::text and attachments.attached_at is null
            ),
            held as (
              select count(*)::int as waiting from attachments
              where attachments.uploaded_by = ${actorId}::text and attachments.attached_at is null
            ),
            written as (
              insert into attachments (channel_id, uploaded_by, upload_group, name, mime_type, size_bytes, bytes)
              select membership.id, ${actorId}::text, ${uploadGroup}::text, ${name}::text, ${mimeType}::text, ${bytes.byteLength}::integer, ${Buffer.from(bytes)}::bytea
              from membership, staged, held
              where staged.waiting < ${MAX_ATTACHMENTS_PER_MESSAGE}::integer and held.waiting < ${MAX_STAGED_ATTACHMENTS_PER_UPLOADER}::integer
              returning id, name, mime_type, size_bytes
            )
            select written.id as "id", written.name as "name", written.mime_type as "mimeType",
              written.size_bytes as "sizeBytes", staged.waiting as "waiting", held.waiting as "held",
              exists (select 1 from membership) as "isMember"
            from staged cross join held left join written on true
          `);
          const a = firstAttempt(rawRows);
          if (!a) return { unavailable: true as const };
          if (a.id !== null) {
            return {
              inserted: {
                id: a.id,
                name: a.name ?? name,
                mimeType: a.mimeType ?? mimeType,
                sizeBytes: a.sizeBytes ?? bytes.byteLength,
              } satisfies UploadedAttachment,
            };
          }
          if (!a.isMember) return { forbidden: true as const };
          if (a.waiting >= MAX_ATTACHMENTS_PER_MESSAGE)
            return { staged: a.waiting };
          return { held: a.held };
        })
        .catch(() => ({ unavailable: true as const }));

      if ("unavailable" in outcome)
        return fail(503, "Couldn't upload that file. Try again.");
      if ("forbidden" in outcome)
        return fail(403, "You're not in this conversation.");
      if ("staged" in outcome) {
        return fail(
          409,
          `You can attach ${MAX_ATTACHMENTS_PER_MESSAGE} files to a message, and ${outcome.staged} are already waiting to send.`,
        );
      }
      if ("held" in outcome) {
        return fail(
          409,
          `You have ${outcome.held} files waiting to send across your conversations, which is the limit. Send or remove some first. Files in a conversation you can't open anymore have to be cleared by an admin.`,
        );
      }
      return { ok: true, data: outcome.inserted };
    },

    async read(actorId, id, options): Promise<AttachmentReadResult> {
      if (!isUuidShaped(id)) return NOT_FOUND;
      const etag = `"${id}"`;
      const where = visibleToActor(database, actorId, id);
      if (ifNoneMatchHolds(options.ifNoneMatch, etag)) {
        const rows = await database
          .select({ id: attachments.id })
          .from(attachments)
          .where(where)
          .catch(() => null);
        if (!rows) return OPEN_FAIL;
        return rows[0]
          ? {
              kind: "not_modified",
              headers: { ETag: etag, "Cache-Control": CACHE },
            }
          : NOT_FOUND;
      }
      if (options.method === "HEAD") {
        const rows = await database
          .select({
            name: attachments.name,
            mimeType: attachments.mimeType,
            sizeBytes: attachments.sizeBytes,
          })
          .from(attachments)
          .where(where)
          .catch(() => null);
        if (!rows) return OPEN_FAIL;
        const meta = rows[0];
        return meta
          ? {
              kind: "head",
              headers: {
                ...attachmentHeaders(meta, etag),
                "Content-Length": String(meta.sizeBytes),
              },
            }
          : NOT_FOUND;
      }
      const rows = await database
        .select({
          name: attachments.name,
          mimeType: attachments.mimeType,
          bytes: attachments.bytes,
        })
        .from(attachments)
        .where(where)
        .catch(() => null);
      if (!rows) return OPEN_FAIL;
      const row = rows[0];
      return row
        ? {
            kind: "body",
            bytes: new Uint8Array(row.bytes),
            headers: attachmentHeaders(row, etag),
          }
        : NOT_FOUND;
    },

    async remove(actorId, id) {
      if (!isUuidShaped(id)) return fail(404, "No such attachment.");
      const removed = await database
        .delete(attachments)
        .where(
          and(
            eq(attachments.id, id),
            eq(attachments.uploadedBy, actorId),
            isNull(attachments.attachedAt),
            isChannelMember(database, actorId),
          ),
        )
        .returning({ id: attachments.id })
        .catch(() => null);
      if (!removed)
        return fail(503, "Couldn't remove that attachment. Try again.");
      if (removed.length > 0) return { ok: true, data: { deleted: true } };

      const rows = await database
        .select({ id: attachments.id })
        .from(attachments)
        .innerJoin(
          channels,
          and(
            eq(channels.id, attachments.channelId),
            isNull(channels.deletedAt),
          ),
        )
        .innerJoin(
          channelMemberships,
          and(
            eq(channelMemberships.channelId, attachments.channelId),
            eq(channelMemberships.userId, actorId),
          ),
        )
        .where(and(eq(attachments.id, id), eq(attachments.uploadedBy, actorId)))
        .catch(() => null);
      if (!rows)
        return fail(503, "Couldn't remove that attachment. Try again.");
      return rows[0]
        ? fail(409, "This attachment is already part of a sent message.")
        : fail(404, "No such attachment.");
    },
  };
}
