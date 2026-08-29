import type { RequestContainer } from "@repo/core/application/di/types";
import { initialiseUserData } from "../../../adapters/cloudflare/__tests__/helpers";
import {
  createTestContainer,
  inUserDataStorage,
} from "../../identity/__tests__/helpers";

export {
  capture,
  createTestContainer,
  inUserDataStorage,
  userDataStub,
} from "../../identity/__tests__/helpers";

// A Durable Object is its name, so a fresh name is a fresh, empty object.
// The per-module prefix keeps two suites in one isolate from addressing
// the same one.
const SUITE = crypto.randomUUID().slice(0, 8);
let account = 0;

/**
 * An initialised User Data DO and a container pointed at it.
 *
 * The schema gate is driven directly rather than by registering through
 * the identity saga: no knowledge path reads the account or settings rows,
 * and paying for a four-phase saga per case buys nothing these suites
 * measure.
 */
export async function withAccount(): Promise<{
  container: RequestContainer;
  userId: string;
}> {
  account += 1;
  const userId = `knowledge-${SUITE}-${account}`;
  await initialiseUserData(userId);
  return { container: createTestContainer(), userId };
}

const AT = new Date("2026-07-10T09:00:00.000Z");

/**
 * Writes a document row directly.
 *
 * The write path exists now, but it insists on a live topic and on every
 * cited memo being there, and it decides the id and the timestamps itself;
 * the read suites want a document in a chosen state, so they place one
 * rather than arrange for it.
 */
export async function seedDocument(
  userId: string,
  document: Readonly<{
    id: string;
    topicId: string;
    title?: string;
    status?: "active" | "trashed";
    updatedAt?: Date;
  }>,
): Promise<void> {
  const status = document.status ?? "active";
  const trashed = status === "trashed";
  await inUserDataStorage(userId, (storage) => {
    storage.sql.exec(
      `INSERT INTO documents (
         id, topic_id, title, body, latest_revision_number, status,
         trashed_at, purge_after, trashed_with, version, created_at, updated_at
       ) VALUES (?, ?, ?, '', 1, ?, ?, ?, NULL, 0, ?, ?)`,
      document.id,
      document.topicId,
      document.title ?? `題 ${document.id}`,
      status,
      trashed ? AT.getTime() : null,
      trashed ? AT.getTime() + 86_400_000 : null,
      AT.getTime(),
      (document.updatedAt ?? AT).getTime(),
    );
  });
}

/** Writes a memo row directly, on the same terms as {@link seedDocument}. */
export async function seedMemo(
  userId: string,
  memo: Readonly<{
    id: string;
    body?: string;
    status?: "active" | "trashed";
    postedAt?: Date;
  }>,
): Promise<void> {
  const status = memo.status ?? "active";
  const trashed = status === "trashed";
  const postedAt = (memo.postedAt ?? AT).getTime();
  await inUserDataStorage(userId, (storage) => {
    storage.sql.exec(
      `INSERT INTO memos (id, body, latest_revision_number, posted_at, status, trashed_at, purge_after, version, updated_at)
       VALUES (?, ?, 1, ?, ?, ?, ?, 0, ?)`,
      memo.id,
      memo.body ?? `本文 ${memo.id}`,
      postedAt,
      status,
      trashed ? postedAt : null,
      trashed ? postedAt + 86_400_000 : null,
      postedAt,
    );
  });
}

export async function seedSourceLink(
  userId: string,
  documentId: string,
  memoId: string,
): Promise<void> {
  await inUserDataStorage(userId, (storage) => {
    storage.sql.exec(
      "INSERT INTO source_links (document_id, memo_id, created_at) VALUES (?, ?, ?)",
      documentId,
      memoId,
      AT.getTime(),
    );
  });
}

/**
 * Removes a memo row outright — what a hard delete leaves behind.
 *
 * `source_links.memo_id` cascades, so the links go with it; that is
 * exactly ADR-003's rule, and it is why a hard-deleted memo leaves no
 * trace on a topic rather than a placeholder.
 */
export async function hardDeleteMemo(
  userId: string,
  memoId: string,
): Promise<void> {
  await inUserDataStorage(userId, (storage) => {
    storage.sql.exec("DELETE FROM memos WHERE id = ?", memoId);
  });
}

/**
 * Moves a topic to the trash by writing the columns directly.
 *
 * `trashTopic` belongs to the slice that owns soft delete, so there is no
 * port call to make here; what these suites need is only the stored state
 * a trashed topic has, as a fixture.
 */
export async function trashTopic(
  userId: string,
  topicId: string,
): Promise<void> {
  const now = Date.now();
  await inUserDataStorage(userId, (storage) => {
    storage.sql.exec(
      `UPDATE topics
       SET status = 'trashed', trashed_at = ?, purge_after = ?, was_archived = 0,
           version = version + 1
       WHERE id = ?`,
      now,
      now + 30 * 86_400_000,
      topicId,
    );
  });
}

export type TopicRow = Readonly<{
  id: string;
  name: string;
  description: string | null;
  status: string;
  version: number;
  updated_at: number;
}>;

export async function topicRowOf(
  userId: string,
  topicId: string,
): Promise<TopicRow | undefined> {
  return inUserDataStorage(
    userId,
    (storage) =>
      storage.sql
        .exec<TopicRow>(
          "SELECT id, name, description, status, version, updated_at FROM topics WHERE id = ?",
          topicId,
        )
        .toArray()[0],
  );
}

export async function countRowsOf(
  userId: string,
  table: string,
): Promise<number> {
  return inUserDataStorage(
    userId,
    (storage) =>
      storage.sql
        .exec<{ n: number }>(`SELECT count(*) AS n FROM ${table}`)
        .toArray()[0]?.n ?? 0,
  );
}

/** Renames a table out from under the reads, so the next one throws. */
export async function hideTable(userId: string, table: string): Promise<void> {
  await inUserDataStorage(userId, (storage) => {
    storage.sql.exec(`ALTER TABLE ${table} RENAME TO ${table}_hidden`);
  });
}

/**
 * What the search index answers for a term, resolved back through the
 * content table by rowid.
 *
 * The projection is the one write nothing else can see: a document written
 * without its entry raises no exception and simply never appears in a
 * result, so the assertions around creation ask what a search finds rather
 * than which statements were issued.
 */
export async function searchHits(
  userId: string,
  term: string,
): Promise<string[]> {
  return inUserDataStorage(userId, (storage) =>
    storage.sql
      .exec<{ id: string }>(
        `SELECT e.id AS id FROM search_fts f
         JOIN search_entries e ON e.rowid = f.rowid
         WHERE search_fts MATCH ?
         ORDER BY e.id`,
        `"${term.replace(/"/g, '""')}"`,
      )
      .toArray()
      .map((row) => row.id),
  );
}

/** The ids one search entry names as its counterparts, sorted. */
export async function sourceIdsOf(
  userId: string,
  id: string,
): Promise<string[]> {
  return inUserDataStorage(userId, (storage) => {
    const row = storage.sql
      .exec<{ source_ids: string }>(
        "SELECT source_ids FROM search_entries WHERE id = ?",
        id,
      )
      .toArray()[0];
    return row === undefined
      ? []
      : (JSON.parse(row.source_ids) as string[]).sort();
  });
}

export type DocumentRow = Readonly<{
  id: string;
  topic_id: string;
  title: string;
  body: string;
  latest_revision_number: number;
  status: string;
  version: number;
}>;

export async function documentRowOf(
  userId: string,
  documentId: string,
): Promise<DocumentRow | undefined> {
  return inUserDataStorage(
    userId,
    (storage) =>
      storage.sql
        .exec<DocumentRow>(
          `SELECT id, topic_id, title, body, latest_revision_number, status, version
           FROM documents WHERE id = ?`,
          documentId,
        )
        .toArray()[0],
  );
}

export type RevisionRow = Readonly<{
  revision_number: number;
  title: string;
  body: string;
  actor_type: string;
  actor_client_name: string | null;
  change_reason: string;
}>;

export async function revisionRowsOf(
  userId: string,
  documentId: string,
): Promise<RevisionRow[]> {
  return inUserDataStorage(userId, (storage) =>
    storage.sql
      .exec<RevisionRow>(
        `SELECT revision_number, title, body, actor_type, actor_client_name, change_reason
         FROM document_revisions WHERE document_id = ? ORDER BY revision_number`,
        documentId,
      )
      .toArray(),
  );
}

export async function sourceMemoIdsOf(
  userId: string,
  documentId: string,
): Promise<string[]> {
  return inUserDataStorage(userId, (storage) =>
    storage.sql
      .exec<{ memo_id: string }>(
        "SELECT memo_id FROM source_links WHERE document_id = ? ORDER BY memo_id",
        documentId,
      )
      .toArray()
      .map((row) => row.memo_id),
  );
}

/** Removes a document row outright — what a hard delete leaves behind. */
export async function hardDeleteDocument(
  userId: string,
  documentId: string,
): Promise<void> {
  await inUserDataStorage(userId, (storage) => {
    storage.sql.exec("DELETE FROM documents WHERE id = ?", documentId);
  });
}

/** Moves a memo to the trash by writing the columns directly. */
export async function trashMemo(userId: string, memoId: string): Promise<void> {
  const now = Date.now();
  await inUserDataStorage(userId, (storage) => {
    storage.sql.exec(
      `UPDATE memos
       SET status = 'trashed', trashed_at = ?, purge_after = ?, version = version + 1
       WHERE id = ?`,
      now,
      now + 30 * 86_400_000,
      memoId,
    );
  });
}
