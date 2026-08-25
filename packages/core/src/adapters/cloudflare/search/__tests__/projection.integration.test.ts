import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { initialiseUserData, nextUserId } from "../../__tests__/helpers";
import {
  rebuildSearchEntry,
  removeSearchEntry,
  type SearchIndexEntry,
  upsertSearchEntry,
} from "../projection";

const TIMESTAMP = new Date("2026-07-22T01:30:00.000Z");

function memoEntry(
  id: string,
  body: string,
  sourceIds: readonly string[] = [],
): SearchIndexEntry {
  return { type: "memo", id, body, timestamp: TIMESTAMP, sourceIds };
}

function documentEntry(
  id: string,
  title: string,
  body: string,
): SearchIndexEntry {
  return {
    type: "document",
    id,
    topicId: "topic-1",
    title,
    body,
    timestamp: TIMESTAMP,
    sourceIds: [],
  };
}

/**
 * Runs a whole case inside one Durable Object.
 *
 * The storage handle cannot leave the callback — the platform refuses I/O
 * objects across objects — so the assertions live in here with the writes.
 */
async function withStorage(
  fn: (storage: DurableObjectStorage) => void,
): Promise<void> {
  const stub = await initialiseUserData(nextUserId());
  await runInDurableObject(stub, (_instance, state) => fn(state.storage));
}

/** Runs a projection call the way a repository does: inside one transaction. */
function inTransaction(
  storage: DurableObjectStorage,
  fn: (sql: SqlStorage) => void,
): void {
  storage.transactionSync(() => fn(storage.sql));
}

function matchArgument(term: string): string {
  return `"${term.replace(/"/g, '""')}"`;
}

/**
 * What the index answers for a term, resolved back through the content
 * table by rowid.
 *
 * **Scoped to the rewrite path**, where the entry survives and only its
 * terms change. There a stale term keeps matching and the row it points at
 * is still joinable, so this answers with it — which is the only way a
 * mis-written subtraction shows up at all, since neither a type nor an
 * exception catches one.
 *
 * **Its reach stops at the removal path.** The join drops every row whose
 * `search_entries` row is gone, so an orphaned index term left behind by a
 * removal is invisible here — it answers `[]` either way. Use
 * {@link indexedRowids} for anything asserted after a removal.
 */
function hits(storage: DurableObjectStorage, term: string): string[] {
  return storage.sql
    .exec<{ id: string }>(
      `SELECT e.id AS id FROM search_fts f
       JOIN search_entries e ON e.rowid = f.rowid
       WHERE search_fts MATCH ?
       ORDER BY e.id`,
      matchArgument(term),
    )
    .toArray()
    .map((row) => row.id);
}

/**
 * What the index answers for a term on its own, with no content table in
 * the query.
 *
 * An external-content table resolves a rowid from the index alone, so this
 * still answers after the base row is gone — which is the only way an
 * orphaned term is observable at all.
 */
function indexedRowids(storage: DurableObjectStorage, term: string): number[] {
  return storage.sql
    .exec<{ rowid: number }>(
      "SELECT rowid FROM search_fts WHERE search_fts MATCH ? ORDER BY rowid",
      matchArgument(term),
    )
    .toArray()
    .map((row) => row.rowid);
}

function entryCount(storage: DurableObjectStorage): number {
  return (
    storage.sql
      .exec<{ n: number }>("SELECT count(*) AS n FROM search_entries")
      .toArray()[0]?.n ?? 0
  );
}

describe("the search projection", () => {
  it("makes a new entry findable", async () => {
    await withStorage((storage) => {
      inTransaction(storage, (sql) =>
        upsertSearchEntry(sql, memoEntry("memo-1", "打ち合わせの控え")),
      );

      expect(hits(storage, "打ち合わせ")).toEqual(["memo-1"]);
    });
  });

  // The property the delete command exists for. An index that kept the old
  // terms would answer the first assertion with `["memo-1"]`, and nothing
  // else in the system would notice.
  it("stops answering with the old text once an entry is rewritten", async () => {
    await withStorage((storage) => {
      inTransaction(storage, (sql) =>
        upsertSearchEntry(sql, memoEntry("memo-1", "古い本文の控え")),
      );
      inTransaction(storage, (sql) =>
        upsertSearchEntry(sql, memoEntry("memo-1", "新しい本文の控え")),
      );

      expect(hits(storage, "古い本文")).toEqual([]);
      expect(hits(storage, "新しい本文")).toEqual(["memo-1"]);
      expect(entryCount(storage)).toBe(1);
    });
  });

  it("keeps the rowid across a rewrite, so the index and the content stay joined", async () => {
    await withStorage((storage) => {
      inTransaction(storage, (sql) =>
        upsertSearchEntry(sql, memoEntry("memo-1", "最初の本文")),
      );
      const before = storage.sql
        .exec<{ rowid: number }>("SELECT rowid FROM search_entries")
        .toArray()[0]?.rowid;

      inTransaction(storage, (sql) =>
        upsertSearchEntry(sql, memoEntry("memo-1", "書き換えた本文")),
      );
      const after = storage.sql
        .exec<{ rowid: number }>("SELECT rowid FROM search_entries")
        .toArray()[0]?.rowid;

      expect(before).toBeDefined();
      expect(after).toBe(before);
    });
  });

  it("indexes a document's title as well as its body", async () => {
    await withStorage((storage) => {
      inTransaction(storage, (sql) =>
        upsertSearchEntry(
          sql,
          documentEntry("doc-1", "配色の方針", "本文はこちらです"),
        ),
      );

      expect(hits(storage, "配色の")).toEqual(["doc-1"]);
      expect(hits(storage, "本文はこちら")).toEqual(["doc-1"]);
    });
  });

  // The index is normalised on the way in, so a half-width query reaches a
  // full-width body. The original spacing stays in the base table, which
  // is where a snippet is cut from.
  it("normalises the indexed text", async () => {
    await withStorage((storage) => {
      inTransaction(storage, (sql) =>
        upsertSearchEntry(sql, memoEntry("memo-1", "  ＡＢＣ１２３  ")),
      );

      const stored = storage.sql
        .exec<{ body: string }>("SELECT body FROM search_entries")
        .toArray()[0]?.body;
      expect(stored).toBe("ABC123");
      expect(hits(storage, "ABC")).toEqual(["memo-1"]);
    });
  });

  it("removes an entry from both tables, and finds nothing afterwards", async () => {
    await withStorage((storage) => {
      inTransaction(storage, (sql) => {
        upsertSearchEntry(sql, memoEntry("memo-1", "消える本文の控え"));
        upsertSearchEntry(sql, memoEntry("memo-2", "残る本文の控え"));
      });
      inTransaction(storage, (sql) => removeSearchEntry(sql, "memo-1"));

      expect(indexedRowids(storage, "消える本文")).toEqual([]);
      expect(indexedRowids(storage, "残る本文")).toHaveLength(1);
      expect(hits(storage, "残る本文")).toEqual(["memo-2"]);
      expect(entryCount(storage)).toBe(1);
    });
  });

  it("treats removing an entry that is not there as done", async () => {
    await withStorage((storage) => {
      expect(() =>
        inTransaction(storage, (sql) => removeSearchEntry(sql, "memo-absent")),
      ).not.toThrow();
    });
  });

  // The counterpart path. Refusing to create is what keeps a trashed item
  // out of the results: its own removal already took its entry away, and a
  // rebuild triggered by a neighbour must not put it back.
  it("rebuilds an entry that exists and refuses to create one that does not", async () => {
    await withStorage((storage) => {
      inTransaction(storage, (sql) =>
        upsertSearchEntry(sql, memoEntry("memo-1", "出典になる本文")),
      );

      const rebuilt = storage.transactionSync(() =>
        rebuildSearchEntry(
          storage.sql,
          memoEntry("memo-1", "作り直した本文", ["doc-1"]),
        ),
      );
      const created = storage.transactionSync(() =>
        rebuildSearchEntry(
          storage.sql,
          memoEntry("memo-trashed", "戻らない本文"),
        ),
      );

      expect(rebuilt).toBe(true);
      expect(created).toBe(false);
      expect(hits(storage, "出典になる")).toEqual([]);
      expect(hits(storage, "作り直した")).toEqual(["memo-1"]);
      expect(hits(storage, "戻らない")).toEqual([]);
      expect(
        storage.sql
          .exec<{ source_ids: string }>("SELECT source_ids FROM search_entries")
          .toArray()[0]?.source_ids,
      ).toBe('["doc-1"]');
    });
  });

  // The projection commits with the write it describes or not at all, so a
  // failure later in the same transaction takes the index entry with it.
  it("is unwound with the transaction it ran in", async () => {
    await withStorage((storage) => {
      expect(() =>
        storage.transactionSync(() => {
          upsertSearchEntry(storage.sql, memoEntry("memo-1", "巻き戻る本文"));
          throw new Error("the write that followed failed");
        }),
      ).toThrow();

      expect(entryCount(storage)).toBe(0);
      expect(indexedRowids(storage, "巻き戻る")).toEqual([]);
    });
  });
});
