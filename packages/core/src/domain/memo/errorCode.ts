export const MemoErrorCode = {
  InvalidId: "MEMO_INVALID_ID",
  EmptyBody: "MEMO_EMPTY_BODY",
  BodyTooLong: "MEMO_BODY_TOO_LONG",
  InvalidRevisionNumber: "MEMO_INVALID_REVISION_NUMBER",
  InvalidCursor: "MEMO_INVALID_CURSOR",
  /**
   * A rollback was handed a revision belonging to another memo. A defence
   * in depth: `findRevision` only ever reads this Durable Object, so the
   * mismatch is not reachable through the shipped path.
   */
  RevisionMismatch: "MEMO_REVISION_MISMATCH",
} as const;

export type MemoErrorCode = (typeof MemoErrorCode)[keyof typeof MemoErrorCode];
