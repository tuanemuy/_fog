import { codePointLength } from "@repo/core/domain/common/text";
import { BusinessRuleError } from "@repo/core/domain/error";
import { KnowledgeErrorCode } from "./errorCode";

const TOPIC_NAME_MAX_LENGTH = 100;
const TOPIC_DESCRIPTION_MAX_LENGTH = 500;
const DOCUMENT_TITLE_MAX_LENGTH = 200;
const DOCUMENT_BODY_MAX_LENGTH = 1_000_000;

declare const topicIdBrand: unique symbol;
declare const documentIdBrand: unique symbol;
declare const documentRevisionIdBrand: unique symbol;
declare const revisionNumberBrand: unique symbol;
declare const topicNameBrand: unique symbol;
declare const topicDescriptionBrand: unique symbol;
declare const documentTitleBrand: unique symbol;
declare const documentBodyBrand: unique symbol;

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

/**
 * A document revision's id.
 *
 * Present although nothing calls it yet: an id is placed ahead of the slice
 * that consumes it, since its shape is settled by
 * `spec/domains/knowledge.md#値オブジェクト` and not by the use a slice makes
 * of it. The revision-writing slice is what reaches for this one.
 *
 * Its limit: the placement is per value object, not a roster, so this file
 * is **not** the whole of that section the way {@link KnowledgeErrorCode} is
 * of its own — `ChangeReason` and `DocumentPatch` arrive with the
 * revision-writing slice, the latter carrying the `apply` behaviour that
 * defines a patch.
 */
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
 *
 * `first()` and `next(n)` are the pair that section defines, kept together
 * even though neither has a caller yet — the revision-writing slice is
 * what uses them.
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
  first: (): RevisionNumber => 1 as RevisionNumber,
  next: (n: RevisionNumber): RevisionNumber =>
    ((n as number) + 1) as RevisionNumber,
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
 */
export type DocumentBody = string & { readonly [documentBodyBrand]: true };

export const DocumentBody = {
  create: (raw: string): DocumentBody => {
    if (codePointLength(raw) > DOCUMENT_BODY_MAX_LENGTH) {
      throw new BusinessRuleError(
        KnowledgeErrorCode.DocumentBodyTooLong,
        `Document body exceeds maximum length (${DOCUMENT_BODY_MAX_LENGTH})`,
      );
    }
    return raw as DocumentBody;
  },
};
