/**
 * The **only** write path into `search_entries` and `search_fts`.
 *
 * Nothing else in the repository issues SQL against either table, and that
 * is a hard rule rather than a preference: `search_fts` is an
 * **external-content** FTS5 table, which does not hold the text it
 * indexes. Removing a row's terms therefore needs the *old* text handed
 * back to it, through a command that does not look like SQL at all:
 *
 * ```sql
 * INSERT INTO search_fts(search_fts, rowid, title, body)
 *   VALUES('delete', <old rowid>, <old title>, <old body>);
 * ```
 *
 * What that buys is that **the order of the statements stops being
 * load-bearing**: the old text is carried in the arguments, so the command
 * subtracts the right terms whether it runs before or after the base row
 * is rewritten or deleted. `DELETE FROM search_fts WHERE rowid = ?` reads
 * the old text back from the content table instead, so it is equivalent
 * only while that row still holds its old values; issued once the base row
 * has moved on, it subtracts the wrong terms — or none — is still accepted
 * by SQLite, raises nothing, and leaves the terms behind, matching against
 * a row that no longer exists. **No type and no exception catches that**;
 * only a query does, and once the base row is gone only a query against
 * the index alone, since a join through `search_entries` drops exactly the
 * orphans. That is why the tests around this module assert what a search
 * finds rather than which statements were issued. Keeping the command
 * inside this module is what bounds the number of places that can get it
 * wrong to one.
 *
 * Every function here is synchronous and expects to be called **inside the
 * `transactionSync` that writes the row it describes** — the projection is
 * committed with the data it projects, or not at all.
 */
import { SystemError, SystemErrorCode } from "@repo/core/application/errors";
import { normalizeForIndex } from "./text";

/**
 * The value one entry is built from — `spec/domains/search.md#IndexEntry`
 * as this adapter receives it.
 *
 * A local type rather than a domain one: the search domain's read side
 * (`SearchIndexPort`) is a separate slice, and the write side is
 * deliberately **not** a port at all. A port could be injected and called
 * outside the transaction that owns it; a function reached only from a
 * repository's write cannot.
 *
 * `title` is the empty string for a memo, which has none.
 */
export type SearchIndexEntry = Readonly<
  | {
      type: "memo";
      id: string;
      body: string;
      timestamp: Date;
      /** Ids of the **active** documents this memo is a source of. */
      sourceIds: readonly string[];
    }
  | {
      type: "document";
      id: string;
      topicId: string;
      title: string;
      body: string;
      timestamp: Date;
      /** Ids of the **active** memos this document was written from. */
      sourceIds: readonly string[];
    }
>;

type EntryRow = Readonly<{
  rowid: number;
  title: string;
  body: string;
}>;

type IndexedText = Readonly<{ title: string; body: string }>;

/**
 * The indexed form of an entry's text.
 *
 * NFKC-normalised and trimmed, because that is what the query side
 * normalises to as well; the original is never copied here — a snippet is
 * built from `memos.body` / `documents.body`, which hold it verbatim.
 */
function indexedTextOf(entry: SearchIndexEntry): IndexedText {
  return {
    title: entry.type === "document" ? normalizeForIndex(entry.title) : "",
    body: normalizeForIndex(entry.body),
  };
}

function findEntryRow(sql: SqlStorage, id: string): EntryRow | null {
  return (
    sql
      .exec<EntryRow>(
        "SELECT rowid, title, body FROM search_entries WHERE id = ?",
        id,
      )
      .toArray()[0] ?? null
  );
}

/**
 * The `source_ids` the entry for `id` currently holds, or `[]` when there
 * is no entry.
 *
 * For a writer that does not own the relationship — a memo's repository
 * cannot see the documents written from it — carrying this value forward
 * is what "built from the target's latest state"
 * (`spec/domains/search.md#IndexEntry`) means for that one field: the
 * stored value *is* the latest state, and passing `[]` instead would
 * silently undo whatever {@link rebuildSearchEntry} last wrote.
 *
 * Reading it here rather than in the caller keeps every statement against
 * `search_entries` inside this module.
 */
export function currentSourceIds(
  sql: SqlStorage,
  id: string,
): readonly string[] {
  const row = sql
    .exec<{ source_ids: string }>(
      "SELECT source_ids FROM search_entries WHERE id = ?",
      id,
    )
    .toArray()[0];
  if (row === undefined) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(row.source_ids);
  } catch (error) {
    throw new SystemError(
      SystemErrorCode.DataIntegrityError,
      "search_entries.source_ids does not hold JSON",
      error,
    );
  }
  if (
    !Array.isArray(parsed) ||
    parsed.some((value) => typeof value !== "string")
  ) {
    throw new SystemError(
      SystemErrorCode.DataIntegrityError,
      "search_entries.source_ids does not hold an array of ids",
    );
  }
  return parsed;
}

/**
 * Subtracts a row's current terms from the index.
 *
 * The old values are read back from `search_entries` **in this same
 * transaction** and passed verbatim. Passing anything else — the new text,
 * or nothing at all — leaves terms behind without failing.
 */
function subtractFromIndex(sql: SqlStorage, row: EntryRow): void {
  sql.exec(
    "INSERT INTO search_fts(search_fts, rowid, title, body) VALUES('delete', ?, ?, ?)",
    row.rowid,
    row.title,
    row.body,
  );
}

function addToIndex(sql: SqlStorage, rowid: number, text: IndexedText): void {
  sql.exec(
    "INSERT INTO search_fts(rowid, title, body) VALUES (?, ?, ?)",
    rowid,
    text.title,
    text.body,
  );
}

function writeEntry(
  sql: SqlStorage,
  entry: SearchIndexEntry,
  text: IndexedText,
  existing: EntryRow | null,
): void {
  const topicId = entry.type === "document" ? entry.topicId : null;
  const sourceIds = JSON.stringify([...entry.sourceIds]);

  if (existing === null) {
    const inserted = sql
      .exec<{ rowid: number }>(
        `INSERT INTO search_entries (id, type, topic_id, title, body, timestamp, source_ids)
         VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING rowid`,
        entry.id,
        entry.type,
        topicId,
        text.title,
        text.body,
        entry.timestamp.getTime(),
        sourceIds,
      )
      .toArray()[0];
    if (inserted === undefined) {
      throw new SystemError(
        SystemErrorCode.DataIntegrityError,
        "search_entries insert returned no rowid",
      );
    }
    addToIndex(sql, inserted.rowid, text);
    return;
  }

  // The rowid is kept: `search_fts` addresses the entry by it, and a fresh
  // one would leave the subtraction above pointing at a row that no longer
  // carries those terms.
  sql.exec(
    `UPDATE search_entries
     SET type = ?, topic_id = ?, title = ?, body = ?, timestamp = ?, source_ids = ?
     WHERE rowid = ?`,
    entry.type,
    topicId,
    text.title,
    text.body,
    entry.timestamp.getTime(),
    sourceIds,
    existing.rowid,
  );
  addToIndex(sql, existing.rowid, text);
}

/**
 * Writes the entry for a target that was just created, edited or restored,
 * creating it when absent.
 *
 * This is the **subject** path: the caller wrote the row this entry
 * describes, so an entry that does not exist yet has to be made. For a
 * target whose own row did not change see {@link rebuildSearchEntry}.
 */
export function upsertSearchEntry(
  sql: SqlStorage,
  entry: SearchIndexEntry,
): void {
  const existing = findEntryRow(sql, entry.id);
  if (existing !== null) subtractFromIndex(sql, existing);
  writeEntry(sql, entry, indexedTextOf(entry), existing);
}

/**
 * Remakes the entry of a target that is already indexed, and does nothing
 * when it is not.
 *
 * This is the **counterpart** path — a document whose source memo was just
 * trashed, a memo whose source document came back — where the target's own
 * row was not written and only its relationships moved.
 *
 * **Not creating a missing entry is the point.** A counterpart with no
 * entry is one that is itself in the trash or already hard-deleted, and
 * writing an entry for it would put a trashed item back into search
 * results, which is exactly what the removal on its own path arranged
 * against. Answers whether an entry was there to remake.
 */
export function rebuildSearchEntry(
  sql: SqlStorage,
  entry: SearchIndexEntry,
): boolean {
  const existing = findEntryRow(sql, entry.id);
  if (existing === null) return false;
  subtractFromIndex(sql, existing);
  writeEntry(sql, entry, indexedTextOf(entry), existing);
  return true;
}

/**
 * Removes a target's entry — a soft delete (the trash does not appear in
 * search results) or a hard one.
 *
 * Idempotent: an id with no entry is not an error, which is what lets a
 * caller remove without first asking whether there was anything to remove.
 */
export function removeSearchEntry(sql: SqlStorage, id: string): void {
  const existing = findEntryRow(sql, id);
  if (existing === null) return;
  subtractFromIndex(sql, existing);
  sql.exec("DELETE FROM search_entries WHERE rowid = ?", existing.rowid);
}
