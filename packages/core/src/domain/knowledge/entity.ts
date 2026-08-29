import { Version } from "@repo/core/domain/common/version";
import { RehydrationError } from "@repo/core/domain/error";
import type { Actor } from "@repo/core/domain/identity/valueObject";
import { UserId } from "@repo/core/domain/identity/valueObject";
import { MemoId } from "@repo/core/domain/memo/valueObject";
import {
  ChangeReason,
  DocumentBody,
  DocumentId,
  DocumentRevisionId,
  DocumentTitle,
  RevisionNumber,
  TopicDescription,
  TopicId,
  TopicName,
} from "./valueObject";

type TopicBase = Readonly<{
  id: TopicId;
  userId: UserId;
  name: TopicName;
  /** `null` is "no description"; the empty string is not a value. */
  description: TopicDescription | null;
  version: Version;
  createdAt: Date;
  updatedAt: Date;
}>;

export type ActiveTopic = TopicBase & Readonly<{ status: "active" }>;

export type ArchivedTopic = TopicBase & Readonly<{ status: "archived" }>;

export type TrashedTopic = TopicBase &
  Readonly<{
    status: "trashed";
    trashedAt: Date;
    /** The retention deadline. Meaningful only while in the trash. */
    purgeAfter: Date;
    wasArchived: boolean;
  }>;

/**
 * The topic aggregate root, as a discriminated union over its lifecycle.
 *
 * `trashedAt` / `purgeAfter` / `wasArchived` exist on the trashed variant
 * alone, so "archived yet carrying a purge deadline" is not a representable
 * state.
 */
export type Topic = ActiveTopic | ArchivedTopic | TrashedTopic;

/** Alive, whichever way. The receiving end of most operations. */
export type LiveTopic = ActiveTopic | ArchivedTopic;

type DocumentBase = Readonly<{
  id: DocumentId;
  userId: UserId;
  /**
   * Every document belongs to a topic. There is no foreign key behind this
   * — see `spec/database/index.md#documents` — so a trashed document may
   * point at a topic that has since been hard-deleted.
   */
  topicId: TopicId;
  title: DocumentTitle;
  body: DocumentBody;
  latestRevision: RevisionNumber;
  version: Version;
  createdAt: Date;
  updatedAt: Date;
}>;

export type ActiveDocument = DocumentBase & Readonly<{ status: "active" }>;

export type TrashedDocument = DocumentBase &
  Readonly<{
    status: "trashed";
    trashedAt: Date;
    purgeAfter: Date;
    /** The topic a set deletion came from; `null` for an individual one. */
    trashedWith: TopicId | null;
  }>;

export type Document = ActiveDocument | TrashedDocument;

/**
 * An immutable snapshot of a document — who, when, why, and the whole text
 * as it stood.
 *
 * It has no `version` and no `updatedAt` because nothing ever rewrites it:
 * a revision is only ever appended, and the history is deleted only when
 * the document itself is hard-deleted.
 *
 * **There is no public factory.** Revisions are minted inside
 * {@link Document}'s own transitions, which is what keeps
 * `revisionNumber` in step with `document.latestRevision` (invariant 3) —
 * a caller able to build one independently could number it anything.
 */
export type DocumentRevision = Readonly<{
  id: DocumentRevisionId;
  documentId: DocumentId;
  revisionNumber: RevisionNumber;
  title: DocumentTitle;
  body: DocumentBody;
  actor: Actor;
  changeReason: ChangeReason;
  createdAt: Date;
}>;

/**
 * A document's reference to a source memo. Identity is
 * `(documentId, memoId)`; the link points at the memo and never at one of
 * its revisions.
 */
export type SourceLink = Readonly<{
  documentId: DocumentId;
  memoId: MemoId;
  createdAt: Date;
}>;

/** What {@link Document.create} produces: the row, its history, its links. */
export type CreatedDocument = Readonly<{
  document: ActiveDocument;
  revision: DocumentRevision;
  sourceLinks: readonly SourceLink[];
}>;

function create(
  params: Readonly<{
    id: string;
    userId: UserId;
    name: string;
    description: string | null;
  }>,
  now: Date,
): ActiveTopic {
  return {
    id: TopicId.create(params.id),
    userId: params.userId,
    name: TopicName.create(params.name),
    description:
      params.description === null
        ? null
        : TopicDescription.create(params.description),
    version: Version.initial(),
    createdAt: now,
    updatedAt: now,
    status: "active",
  };
}

/**
 * The three edits that keep a topic in the state it was in.
 *
 * `T extends LiveTopic` rather than `LiveTopic`: an archived topic can be
 * renamed and re-described, and returning the union would erase which of
 * the two states the caller started from — the caller would then have to
 * re-narrow before archiving. The cast is what carries that through the
 * spread, and it is sound because `status` is the discriminant and none of
 * the three touches it.
 */
function rename<T extends LiveTopic>(topic: T, name: string, now: Date): T {
  return {
    ...topic,
    name: TopicName.create(name),
    version: Version.next(topic.version),
    updatedAt: now,
  } as T;
}

function changeDescription<T extends LiveTopic>(
  topic: T,
  description: string | null,
  now: Date,
): T {
  return {
    ...topic,
    description:
      description === null ? null : TopicDescription.create(description),
    version: Version.next(topic.version),
    updatedAt: now,
  } as T;
}

/**
 * Advances the version with nothing else changed.
 *
 * Two callers need it and neither is a business change: an update that
 * asked for the state the topic is already in still writes
 * (TC-updateTopic-007 / 008), and creating a document touches its topic so
 * that a topic which gained a document is a topic that was updated. A
 * creation racing an archive or a trash is excluded by the unit of work
 * being one `transactionSync`, not by this — the `version` spent here
 * bites only a writer holding the topic's OCC token across a transaction
 * boundary (`spec/usecases/knowledge.md#createDocument`). It is here rather
 * than in the adapter because "what the next version is" is the
 * aggregate's to say — a repository computing `expectedVersion + 1` itself
 * would disagree with an entity that two transitions had already advanced
 * twice.
 */
function touch<T extends LiveTopic>(topic: T, now: Date): T {
  return {
    ...topic,
    version: Version.next(topic.version),
    updatedAt: now,
  } as T;
}

function archive(topic: ActiveTopic, now: Date): ArchivedTopic {
  return {
    ...topic,
    version: Version.next(topic.version),
    updatedAt: now,
    status: "archived",
  };
}

function unarchive(topic: ArchivedTopic, now: Date): ActiveTopic {
  return {
    ...topic,
    version: Version.next(topic.version),
    updatedAt: now,
    status: "active",
  };
}

// Loose-typed because adapters feed untrusted persistence rows; every
// field is re-validated through its value object inside `reconstruct`.
type ReconstructTopicInput = Readonly<{
  id: string;
  userId: string;
  name: string;
  description: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  status: string;
  trashedAt: Date | null;
  purgeAfter: Date | null;
  wasArchived: boolean | null;
}>;

type ReconstructDocumentInput = Readonly<{
  id: string;
  userId: string;
  topicId: string;
  title: string;
  body: string;
  latestRevision: number;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  status: string;
  trashedAt: Date | null;
  purgeAfter: Date | null;
  trashedWith: string | null;
}>;

type ReconstructSourceLinkInput = Readonly<{
  documentId: string;
  memoId: string;
  createdAt: Date;
}>;

export const Topic = {
  create,
  rename,
  changeDescription,
  touch,
  archive,
  unarchive,

  /**
   * Rebuilds a stored topic.
   *
   * Value objects raise `BusinessRuleError` to mean "fresh input is
   * invalid". The same failure on a stored row means the persisted data
   * drifted from the schema, so everything here is wrapped in
   * `RehydrationError`, which adapters translate into
   * `SystemError(DataIntegrityError)`.
   */
  reconstruct: (input: ReconstructTopicInput): Topic => {
    try {
      const base = {
        id: TopicId.create(input.id),
        userId: UserId.create(input.userId),
        name: TopicName.create(input.name),
        description:
          input.description === null
            ? null
            : TopicDescription.create(input.description),
        version: Version.create(input.version),
        createdAt: input.createdAt,
        updatedAt: input.updatedAt,
      } satisfies TopicBase;

      if (input.status === "active" || input.status === "archived") {
        if (
          input.trashedAt !== null ||
          input.purgeAfter !== null ||
          input.wasArchived !== null
        ) {
          throw new Error("A live topic carries trash columns");
        }
        return { ...base, status: input.status };
      }
      if (input.status !== "trashed") {
        throw new Error(`Unknown topic status: ${input.status}`);
      }
      if (
        input.trashedAt === null ||
        input.purgeAfter === null ||
        input.wasArchived === null
      ) {
        throw new Error("A trashed topic is missing its trash columns");
      }
      return {
        ...base,
        status: "trashed",
        trashedAt: input.trashedAt,
        purgeAfter: input.purgeAfter,
        wasArchived: input.wasArchived,
      };
    } catch (error) {
      throw new RehydrationError(
        `Failed to rehydrate Topic (id=${input.id})`,
        error,
      );
    }
  },
};

type CreateDocumentParams = Readonly<{
  id: string;
  revisionId: string;
  userId: UserId;
  topicId: TopicId;
  title: string;
  body: string;
  actor: Actor;
  changeReason: string;
  sourceMemoIds: readonly MemoId[];
}>;

/**
 * A brand-new document, its first revision and its source links.
 *
 * **Neither the topic nor the memos are checked to exist here.** That is
 * the usecase's, inside the same unit of work as the write
 * (`spec/domains/knowledge.md#Document`): the domain has no repository to
 * ask, and a check made here would be a second, weaker copy of one made
 * there.
 *
 * `sourceMemoIds` may be empty — a document written from nothing is a
 * legitimate one (S-DT-04) — and repeats collapse, because
 * `(documentId, memoId)` is the link's identity and the same memo cited
 * twice is one citation. The first occurrence's position is kept, so the
 * order the caller asked for survives.
 */
function createDocument(
  params: CreateDocumentParams,
  now: Date,
): CreatedDocument {
  const id = DocumentId.create(params.id);
  const title = DocumentTitle.create(params.title);
  const body = DocumentBody.create(params.body);
  const revisionNumber = RevisionNumber.first();

  const document: ActiveDocument = {
    id,
    userId: params.userId,
    topicId: params.topicId,
    title,
    body,
    latestRevision: revisionNumber,
    version: Version.initial(),
    createdAt: now,
    updatedAt: now,
    status: "active",
  };

  const revision: DocumentRevision = {
    id: DocumentRevisionId.create(params.revisionId),
    documentId: id,
    revisionNumber,
    title,
    body,
    actor: params.actor,
    changeReason: ChangeReason.create(params.changeReason),
    createdAt: now,
  };

  const sourceLinks = [...new Set(params.sourceMemoIds)].map((memoId) => ({
    documentId: id,
    memoId,
    createdAt: now,
  }));

  return { document, revision, sourceLinks };
}

/**
 * The document aggregate, as far as this slice needs it.
 *
 * **Limit: creation and reads.** `edit` / `rollback` / the trash
 * transitions (`softDelete` / `restore` / `moveToTopic`) arrive with the
 * slices that own them, and `DocumentRevision` gains no factory of its own
 * when they do — every one of them mints its revision from inside here.
 */
export const Document = {
  create: createDocument,

  reconstruct: (input: ReconstructDocumentInput): Document => {
    try {
      const base = {
        id: DocumentId.create(input.id),
        userId: UserId.create(input.userId),
        topicId: TopicId.create(input.topicId),
        title: DocumentTitle.create(input.title),
        body: DocumentBody.create(input.body),
        latestRevision: RevisionNumber.create(input.latestRevision),
        version: Version.create(input.version),
        createdAt: input.createdAt,
        updatedAt: input.updatedAt,
      } satisfies DocumentBase;

      if (input.status === "active") {
        if (
          input.trashedAt !== null ||
          input.purgeAfter !== null ||
          input.trashedWith !== null
        ) {
          throw new Error("An active document carries trash columns");
        }
        return { ...base, status: "active" };
      }
      if (input.status !== "trashed") {
        throw new Error(`Unknown document status: ${input.status}`);
      }
      if (input.trashedAt === null || input.purgeAfter === null) {
        throw new Error("A trashed document is missing its trash columns");
      }
      return {
        ...base,
        status: "trashed",
        trashedAt: input.trashedAt,
        purgeAfter: input.purgeAfter,
        trashedWith:
          input.trashedWith === null ? null : TopicId.create(input.trashedWith),
      };
    } catch (error) {
      throw new RehydrationError(
        `Failed to rehydrate Document (id=${input.id})`,
        error,
      );
    }
  },
};

export const SourceLink = {
  reconstruct: (input: ReconstructSourceLinkInput): SourceLink => {
    try {
      return {
        documentId: DocumentId.create(input.documentId),
        memoId: MemoId.create(input.memoId),
        createdAt: input.createdAt,
      };
    } catch (error) {
      throw new RehydrationError(
        `Failed to rehydrate SourceLink (documentId=${input.documentId}, memoId=${input.memoId})`,
        error,
      );
    }
  },
};
