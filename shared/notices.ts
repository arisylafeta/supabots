/**
 * NOTICES OPENBOT SHOWS A PERSON ONCE, AND THE RULE FOR WHEN.
 *
 * A notice (a nudge) is shown to a person at most until they answer it. Either answer is saved to
 * their preferences as the notice's id in `dismissedNotices`, so no device shows it again. Whether one
 * is due now is the server's call, made on every read of the person's preferences (`noticesDue`), so
 * the rule below is kept in one place and every app reads the same answer.
 *
 * A new nudge is a new id here, a rule on the server, and a card in the app. The preferences, the
 * dismissal and the events (`POST .../nudge-events`) need nothing new.
 */

/** The ask to star OpenBot on GitHub, in the personal edition only. */
export const STAR_ON_GITHUB = "star-on-github";

/** What a notice id may be: `NoticeId` in api/openapi/common.yaml. */
export const NOTICE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The most notices one person's list holds: `maxItems` in api/openapi/accounts.yaml. */
export const MAX_NOTICES = 64;
