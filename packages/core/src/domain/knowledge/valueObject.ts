/**
 * The knowledge domain's value objects.
 *
 * **Limit: this is the slice's share of
 * `spec/domains/knowledge.md#値オブジェクト`, not the whole of that
 * section** — unlike {@link KnowledgeErrorCode}, which is a roster and
 * carries every code its own section names. `DocumentPatch` arrives with
 * the AI editing slice that calls it, carrying the `apply` behaviour that
 * defines a patch.
 */

import { codePointLength } from "@repo/core/domain/common/text";
import { BusinessRuleError } from "@repo/core/domain/error";
import { KnowledgeErrorCode } from "./errorCode";

const TOPIC_NAME_MAX_LENGTH = 100;
const TOPIC_DESCRIPTION_MAX_LENGTH = 500;
const DOCUMENT_TITLE_MAX_LENGTH = 200;
const CHANGE_REASON_MAX_LENGTH = 200;

/**
 * The one definition of how long a {@link DocumentBody} may be.
 *
 * Named for its unit rather than after the `*_MAX_LENGTH` constants beside
 * it, because the count is code points and not UTF-16 code units, and
 * because `apps/web` has a `DOCUMENT_BODY_MAX_LENGTH` of its own — a
 * transport DoS ceiling, a different decision about a different budget.
 *
 * **Exported so tests can pin the numbers that shadow it, not so the value
 * can be reused as a `.max()`.** Restating a business rule at a transport
 * boundary is what the two-point validation rule forbids; enforcing this
 * one is `DocumentBody.create`'s job alone, so production code must not
 * import it. **Limit: nothing enforces that rule beyond review** — no test
 * and no lint scans for the import.
 */
export const DOCUMENT_BODY_MAX_CODE_POINTS = 400_000;

declare const topicIdBrand: unique symbol;
declare const documentIdBrand: unique symbol;
declare const documentRevisionIdBrand: unique symbol;
declare const revisionNumberBrand: unique symbol;
declare const topicNameBrand: unique symbol;
declare const topicDescriptionBrand: unique symbol;
declare const documentTitleBrand: unique symbol;
declare const documentBodyBrand: unique symbol;
declare const changeReasonBrand: unique symbol;

// Ids are opaque non-empty strings to the domain; the format (UUIDv7 here)
// belongs to `IdGenerator`, which keeps the generator swappable.
function opaqueId(
  raw: string,
  code: KnowledgeErrorCode,
  label: string,
): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new BusinessRuleError(code, `Invalid ${label} id`);
  }
  return trimmed;
}

export type TopicId = string & { readonly [topicIdBrand]: true };

export const TopicId = {
  create: (raw: string): TopicId =>
    opaqueId(raw, KnowledgeErrorCode.InvalidTopicId, "topic") as TopicId,
};

export type DocumentId = string & { readonly [documentIdBrand]: true };

export const DocumentId = {
  create: (raw: string): DocumentId =>
    opaqueId(
      raw,
      KnowledgeErrorCode.InvalidDocumentId,
      "document",
    ) as DocumentId,
};

export type DocumentRevisionId = string & {
  readonly [documentRevisionIdBrand]: true;
};

export const DocumentRevisionId = {
  create: (raw: string): DocumentRevisionId =>
    opaqueId(
      raw,
      KnowledgeErrorCode.InvalidRevisionId,
      "document revision",
    ) as DocumentRevisionId,
};

/**
 * A document's revision number — 1-based and its own brand.
 *
 * **Deliberately not the memo domain's `RevisionNumber`, despite the
 * identical shape.** Each domain defines its own and neither imports the
 * other's (`spec/domains/knowledge.md#RevisionNumber`): the coincidence is
 * in the concept, and sharing the type would make a document revision
 * number pass where a memo one is expected.
 */
export type RevisionNumber = number & { readonly [revisionNumberBrand]: true };

export const RevisionNumber = {
  create: (raw: number): RevisionNumber => {
    if (!Number.isInteger(raw) || raw < 1) {
      throw new BusinessRuleError(
        KnowledgeErrorCode.InvalidRevisionNumber,
        `Revision number must be an integer >= 1: ${raw}`,
      );
    }
    return raw as RevisionNumber;
  },

  /** The number every history starts at. */
  first: (): RevisionNumber => 1 as RevisionNumber,

  next: (current: RevisionNumber): RevisionNumber =>
    (current + 1) as RevisionNumber,
};

/**
 * A topic's name.
 *
 * **The stored value is the trimmed one**, unlike `MemoBody`, whose padding
 * is part of the memo. A name is a label the screen sorts and lists by, so
 * two names differing only in their padding would read as duplicates while
 * sorting apart. The 100 bound is counted in Unicode code points and
 * measured on that same trimmed value.
 *
 * Newlines are refused rather than collapsed: a name that wrapped would
 * change the height of every row it appears in.
 */
export type TopicName = string & { readonly [topicNameBrand]: true };

export const TopicName = {
  create: (raw: string): TopicName => {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      throw new BusinessRuleError(
        KnowledgeErrorCode.EmptyTopicName,
        "Topic name cannot be empty",
      );
    }
    if (/[\r\n]/.test(trimmed)) {
      throw new BusinessRuleError(
        KnowledgeErrorCode.TopicNameMultiline,
        "Topic name cannot contain a line break",
      );
    }
    if (codePointLength(trimmed) > TOPIC_NAME_MAX_LENGTH) {
      throw new BusinessRuleError(
        KnowledgeErrorCode.TopicNameTooLong,
        `Topic name exceeds maximum length (${TOPIC_NAME_MAX_LENGTH})`,
      );
    }
    return trimmed as TopicName;
  },
};

/**
 * A topic's description — plain text over a few lines.
 *
 * **The empty string is not a value here.** "No description" is the
 * entity's `null`, so optionality is never carried inside the value
 * (`spec/domains/knowledge.md#TopicDescription`). Trimmed and bounded on
 * the same terms as {@link TopicName}, newlines excepted: a description is
 * allowed to wrap.
 */
export type TopicDescription = string & {
  readonly [topicDescriptionBrand]: true;
};

export const TopicDescription = {
  create: (raw: string): TopicDescription => {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      throw new BusinessRuleError(
        KnowledgeErrorCode.EmptyTopicDescription,
        "Topic description cannot be empty",
      );
    }
    if (codePointLength(trimmed) > TOPIC_DESCRIPTION_MAX_LENGTH) {
      throw new BusinessRuleError(
        KnowledgeErrorCode.TopicDescriptionTooLong,
        `Topic description exceeds maximum length (${TOPIC_DESCRIPTION_MAX_LENGTH})`,
      );
    }
    return trimmed as TopicDescription;
  },
};

export type DocumentTitle = string & { readonly [documentTitleBrand]: true };

export const DocumentTitle = {
  create: (raw: string): DocumentTitle => {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      throw new BusinessRuleError(
        KnowledgeErrorCode.EmptyDocumentTitle,
        "Document title cannot be empty",
      );
    }
    if (/[\r\n]/.test(trimmed)) {
      throw new BusinessRuleError(
        KnowledgeErrorCode.DocumentTitleMultiline,
        "Document title cannot contain a line break",
      );
    }
    if (codePointLength(trimmed) > DOCUMENT_TITLE_MAX_LENGTH) {
      throw new BusinessRuleError(
        KnowledgeErrorCode.DocumentTitleTooLong,
        `Document title exceeds maximum length (${DOCUMENT_TITLE_MAX_LENGTH})`,
      );
    }
    return trimmed as DocumentTitle;
  },
};

/**
 * A document's body — structured text the domain never parses.
 *
 * The empty string is accepted: a document that has been created and not
 * yet written is a legitimate state. The value is stored verbatim, since
 * leading and trailing whitespace can be part of the markup.
 *
 * The maximum counts code points and is worked back from the Durable
 * Object's 2 MB row cap at the worst case of four bytes per code point;
 * `spec/database/index.md#documents`「本文上限のバイト予算」 carries the
 * arithmetic and the reserve it leaves.
 *
 * **Limit: the rows it guarantees are `documents` and `document_revisions`,
 * not the search projection.** `search_entries.body` holds the body after
 * NFKC normalisation, which expands one code point into as many as
 * eighteen, so that row can still reach the platform's limit and surface as
 * `SystemError(DatabaseError)` from the write. Issue #107 tracks bounding
 * it, by truncating the normalised body on the projection side.
 *
 * **Lowering this value is destructive to rows already stored.** The
 * maximum runs on reads too — `Document.reconstruct` rebuilds the body
 * through {@link DocumentBody.create} — and on deletes, since a hard delete
 * re-reads its target for an OCC token first. A row past the new maximum
 * can therefore neither be read nor thrown away.
 *
 * **Signal that this value's premise has broken**: a
 * `SystemError(DataIntegrityError)` attributable to body length, raised
 * from a read or a delete. It means rows past the maximum exist after all,
 * and what that calls for is relaxing the re-validation on rehydration —
 * not re-tuning the number.
 * `spec/adr/007-rehydration-revalidates-stored-rows.md` is the authority on
 * that.
 */
export type DocumentBody = string & { readonly [documentBodyBrand]: true };

export const DocumentBody = {
  create: (raw: string): DocumentBody => {
    if (codePointLength(raw) > DOCUMENT_BODY_MAX_CODE_POINTS) {
      throw new BusinessRuleError(
        KnowledgeErrorCode.DocumentBodyTooLong,
        `Document body exceeds maximum length (${DOCUMENT_BODY_MAX_CODE_POINTS})`,
      );
    }
    return raw as DocumentBody;
  },
};

/**
 * The one-line "why" every revision carries.
 *
 * **Non-empty is the domain's rule and it has no default.** Supplying
 * 「作成」/「手動編集」when a person left the field blank is the
 * application layer's (`spec/domains/knowledge.md#ChangeReason`), which is
 * what keeps the AI path — where the reason is mandatory — from inheriting
 * a default that would hollow the requirement out.
 *
 * Trimmed, single-line and bounded at 200 code points on the same terms as
 * {@link TopicName}: the value is read as one line beside a revision
 * number, and one that wrapped would change the height of every row.
 */
export type ChangeReason = string & { readonly [changeReasonBrand]: true };

export const ChangeReason = {
  create: (raw: string): ChangeReason => {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      throw new BusinessRuleError(
        KnowledgeErrorCode.EmptyChangeReason,
        "Change reason cannot be empty",
      );
    }
    if (/[\r\n]/.test(trimmed)) {
      throw new BusinessRuleError(
        KnowledgeErrorCode.ChangeReasonMultiline,
        "Change reason cannot contain a line break",
      );
    }
    if (codePointLength(trimmed) > CHANGE_REASON_MAX_LENGTH) {
      throw new BusinessRuleError(
        KnowledgeErrorCode.ChangeReasonTooLong,
        `Change reason exceeds maximum length (${CHANGE_REASON_MAX_LENGTH})`,
      );
    }
    return trimmed as ChangeReason;
  },
};
