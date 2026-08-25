import { codePointLength } from "@repo/core/domain/common/text";
import { BusinessRuleError } from "@repo/core/domain/error";
import { MemoErrorCode } from "./errorCode";

const BODY_MAX_LENGTH = 10_000;

declare const memoIdBrand: unique symbol;
declare const memoBodyBrand: unique symbol;
declare const revisionNumberBrand: unique symbol;
declare const timelineCursorBrand: unique symbol;

export type MemoId = string & { readonly [memoIdBrand]: true };

// Ids are opaque non-empty strings to the domain; the format (UUIDv7 here)
// belongs to `IdGenerator`, which keeps the generator swappable.
export const MemoId = {
  create: (raw: string): MemoId => {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      throw new BusinessRuleError(MemoErrorCode.InvalidId, "Invalid memo id");
    }
    return trimmed as MemoId;
  },
};

/**
 * A memo's plain-text body.
 *
 * **Trimming decides emptiness and nothing else.** The stored value is the
 * input verbatim, so leading / trailing whitespace the user typed survives
 * — a memo is unstructured text and the domain interprets no structure in
 * it (Markdown is a rendering-time reading).
 *
 * The 10,000 bound is counted in Unicode code points, not UTF-16 code
 * units: a body of 10,000 emoji is 10,000 characters, not 20,000.
 */
export type MemoBody = string & { readonly [memoBodyBrand]: true };

export const MemoBody = {
  create: (raw: string): MemoBody => {
    if (raw.trim().length === 0) {
      throw new BusinessRuleError(
        MemoErrorCode.EmptyBody,
        "Memo body cannot be empty",
      );
    }
    if (codePointLength(raw) > BODY_MAX_LENGTH) {
      throw new BusinessRuleError(
        MemoErrorCode.BodyTooLong,
        `Memo body exceeds maximum length (${BODY_MAX_LENGTH})`,
      );
    }
    return raw as MemoBody;
  },

  /** Decides "unchanged" for `edit` / `rollback`, so it compares in full. */
  equals: (a: MemoBody, b: MemoBody): boolean => a === b,

  maxLength: BODY_MAX_LENGTH,
};

export type RevisionNumber = number & { readonly [revisionNumberBrand]: true };

export const RevisionNumber = {
  create: (raw: number): RevisionNumber => {
    if (!Number.isInteger(raw) || raw < 1) {
      throw new BusinessRuleError(
        MemoErrorCode.InvalidRevisionNumber,
        `Revision number must be an integer >= 1: ${raw}`,
      );
    }
    return raw as RevisionNumber;
  },
  first: (): RevisionNumber => 1 as RevisionNumber,
  next: (n: RevisionNumber): RevisionNumber =>
    ((n as number) + 1) as RevisionNumber,
};

/**
 * An opaque position in the timeline.
 *
 * **It carries a position and not a direction**: the same cursor can be
 * read both ways, and which way is `findTimelinePage`'s `direction`. What
 * is encoded inside is an adapter implementation detail — neither the
 * domain nor the application layer interprets it, and a value that does
 * not decode is the adapter's `ValidationError`, distinct from the
 * emptiness violation this factory raises.
 */
export type TimelineCursor = string & { readonly [timelineCursorBrand]: true };

export const TimelineCursor = {
  create: (raw: string): TimelineCursor => {
    if (raw.trim().length === 0) {
      throw new BusinessRuleError(
        MemoErrorCode.InvalidCursor,
        "Timeline cursor cannot be empty",
      );
    }
    return raw as TimelineCursor;
  },
};
