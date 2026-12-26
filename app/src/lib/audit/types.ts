/** One row of the audit trail as the API returns it. */
export type AuditEvent = {
  id: string;
  actorUserId: string | null;
  /** Absent on a deployment that has not migrated yet. */
  initiatorKind?: string;
  initiatorId?: string | null;
  eventType: string;
  targetType: string;
  targetId: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
  /**
   * The name the page found for the row's subject, where the trail stores an id: a skill's title
   * ("Write a skill" for `skill-creator`). Not part of the stored row, so older rows read it too.
   */
  subjectTitle?: string;
  /**
   * The address of the person the page found for the row's `actorUserId`, where the row records
   * none of its own: a Bot's action, run on its person's authority. Not part of the stored row
   * (components/manage/audit-page.tsx, `withPeopleNamed`).
   */
  startedBy?: string;
};
