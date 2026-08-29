import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { readSchemaVersion } from "../migrationGate";
import { IDENTITY_DIRECTORY_TABLES } from "../schema/identityDirectory";
import { USER_DATA_TABLES } from "../schema/userData";
import {
  initialiseBucket,
  initialiseUserData,
  nextBucket,
  nextUserId,
} from "./helpers";

// The Durable Object's SQLite carries internal bookkeeping tables; only
// the ones the migration plan creates are the subject here.
const INTERNAL = /^(sqlite_|_cf)/;

function tablesOf(storage: DurableObjectStorage): string[] {
  return storage.sql
    .exec<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    )
    .toArray()
    .map((row) => row.name)
    .filter((name) => !INTERNAL.test(name));
}

function indexesOf(storage: DurableObjectStorage): string[] {
  return storage.sql
    .exec<{ name: string }>(
      // `sql IS NOT NULL` excludes the indexes SQLite creates implicitly
      // for primary keys and unique constraints.
      "SELECT name FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL ORDER BY name",
    )
    .toArray()
    .map((row) => row.name)
    .filter((name) => !INTERNAL.test(name));
}

function columnCount(storage: DurableObjectStorage, table: string): number {
  return storage.sql
    .exec(`SELECT * FROM pragma_table_info('${table}')`)
    .toArray().length;
}

// Schema v1 is stated in counts, so the counts are measured rather than
// left to review — nothing in the type system or the linter notices a
// table that stopped being created, and **that v1 is still v1** is the
// rule this file pins hardest: until the first production deployment,
// every slice extends v1 in place and `schema_version` stays at 1.
//
// The three indexes per asynchronous-work table are also the premise of
// the Alarm's four-way minimum, and the two halves of that premise are
// not the same: the leased minima are seeks because `*_lease_idx` leads
// on `status`, while the runnable minima are seeks only because their
// statements spell the partial predicate of `*_runnable_idx` out. This
// file pins that the indexes exist and are named as declared; which plan
// each statement actually gets is asserted in
// `alarmSchedule.integration.test.ts`.
describe("User Data DO schema v1", () => {
  it("creates exactly the declared tables and indexes, with the declared column counts", async () => {
    const userId = nextUserId();
    const stub = await initialiseUserData(userId);

    await runInDurableObject(stub, (_instance, state) => {
      // The four `search_fts_*` entries are SQLite's, created for the
      // FTS5 virtual table; they are listed rather than filtered so that
      // one of them disappearing — which would mean the virtual table is
      // no longer what it says — is visible here.
      expect(tablesOf(state.storage)).toEqual([
        "_meta",
        "account",
        "credential_locators",
        "document_revisions",
        "documents",
        "jobs",
        "memo_revisions",
        "memos",
        "operations",
        "outbox_events",
        "search_entries",
        "search_fts",
        "search_fts_config",
        "search_fts_data",
        "search_fts_docsize",
        "search_fts_idx",
        "source_links",
        "topics",
        "user_settings",
      ]);

      expect(indexesOf(state.storage)).toEqual([
        "cl_hmac_uq",
        "doc_revs_doc_rev_uq",
        "docs_purge_idx",
        "docs_topic_active_idx",
        "docs_topic_trashed_idx",
        "docs_trash_idx",
        "docs_updated_idx",
        "jobs_completed_idx",
        "jobs_lease_idx",
        "jobs_runnable_idx",
        "memos_purge_idx",
        "memos_timeline_idx",
        "memos_trash_idx",
        "outbox_completed_idx",
        "outbox_lease_idx",
        "outbox_runnable_idx",
        "search_entries_id_uq",
        "search_entries_order_idx",
        "search_entries_topic_idx",
        "source_links_memo_idx",
        "topics_live_idx",
        "topics_purge_idx",
        "topics_trash_idx",
      ]);

      expect(columnCount(state.storage, "account")).toBe(8);
      expect(columnCount(state.storage, "user_settings")).toBe(4);
      expect(columnCount(state.storage, "credential_locators")).toBe(11);
      expect(columnCount(state.storage, "memos")).toBe(9);
      expect(columnCount(state.storage, "memo_revisions")).toBe(7);
      expect(columnCount(state.storage, "topics")).toBe(10);
      expect(columnCount(state.storage, "documents")).toBe(12);
      expect(columnCount(state.storage, "document_revisions")).toBe(10);
      expect(columnCount(state.storage, "source_links")).toBe(3);
      expect(columnCount(state.storage, "search_entries")).toBe(8);
      expect(columnCount(state.storage, "jobs")).toBe(11);
      expect(columnCount(state.storage, "outbox_events")).toBe(13);
      expect(columnCount(state.storage, "operations")).toBe(7);
      expect(columnCount(state.storage, "_meta")).toBe(2);
    });
  });

  // `search_entries.rowid` has to be the *true* rowid: `search_fts` names
  // it as `content_rowid`, and the delete command the projection issues is
  // handed that value. A surrogate INTEGER column would look identical in
  // the column count above and break the index silently.
  it("makes search_entries.rowid the table's rowid alias", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec(
        `INSERT INTO search_entries (rowid, id, type, topic_id, title, body, timestamp, source_ids)
         VALUES (7, 'memo-1', 'memo', NULL, '', 'body', 1, '[]')`,
      );
      const row = state.storage.sql
        .exec<{ rowid: number; alias: number }>(
          "SELECT rowid, rowid AS alias FROM search_entries WHERE id = 'memo-1'",
        )
        .toArray()[0];
      expect(row?.rowid).toBe(7);
      expect(row?.alias).toBe(7);
    });
  });

  it("constrains the discriminated union of `memos`", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, (_instance, state) => {
      expect(() =>
        state.storage.sql.exec(
          `INSERT INTO memos (id, body, latest_revision_number, posted_at, status, trashed_at, purge_after, version, updated_at)
           VALUES ('m', 'b', 1, 1, 'active', 1, 1, 0, 1)`,
        ),
      ).toThrow();
      expect(() =>
        state.storage.sql.exec(
          `INSERT INTO memos (id, body, latest_revision_number, posted_at, status, trashed_at, purge_after, version, updated_at)
           VALUES ('m', 'b', 1, 1, 'trashed', NULL, NULL, 0, 1)`,
        ),
      ).toThrow();
    });
  });

  // The composite primary key is the last line of defence for a memo's
  // history being linear, and the index list above cannot see it: the
  // implicit `sqlite_autoindex_memo_revisions_1` is filtered out by
  // `indexesOf`, and the column count would not move if the key were
  // dropped.
  it("keeps `(memo_id, revision_number)` unique in `memo_revisions`", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec(
        `INSERT INTO memos (id, body, latest_revision_number, posted_at, status, trashed_at, purge_after, version, updated_at)
         VALUES ('m', 'b', 1, 1, 'active', NULL, NULL, 0, 1)`,
      );
      const insert = () =>
        state.storage.sql.exec(
          `INSERT INTO memo_revisions (memo_id, revision_number, actor_type, actor_connection_id, actor_client_name, body, created_at)
           VALUES ('m', 1, 'user', NULL, NULL, 'b', 1)`,
        );
      insert();
      expect(insert).toThrow();
    });
  });

  it("constrains the three-way union of `topics`", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, (_instance, state) => {
      // The id is a parameter so that the two legitimate rows below can
      // both land: a second `'t'` would fail on the primary key and turn
      // the positive control into another negative one.
      const insert = (
        id: string,
        status: string,
        trashedAt: number | null,
        purgeAfter: number | null,
        wasArchived: number | null,
      ) =>
        state.storage.sql.exec(
          `INSERT INTO topics (id, name, description, status, trashed_at, purge_after, was_archived, version, created_at, updated_at)
           VALUES (?, 'n', NULL, ?, ?, ?, ?, 0, 1, 1)`,
          id,
          status,
          trashedAt,
          purgeAfter,
          wasArchived,
        );
      // A live topic carrying any of the three trash columns.
      expect(() => insert("t", "active", 1, 1, 0)).toThrow();
      expect(() => insert("t", "archived", null, null, 1)).toThrow();
      // A trashed topic missing them, or remembering a non-boolean.
      expect(() => insert("t", "trashed", null, null, null)).toThrow();
      expect(() => insert("t", "trashed", 1, 1, 2)).toThrow();
      // The value domain of `status` itself.
      expect(() => insert("t", "nonsense", null, null, null)).toThrow();
      // Both legitimate shapes, for contrast: without them a statement
      // broken for some other reason would throw everywhere and pass.
      insert("live", "active", null, null, null);
      insert("gone", "trashed", 1, 1, 0);
    });
  });

  // Invariant 8. A `trashed_with` naming another topic would make a set
  // restore pick up a document the set never contained, and neither the
  // column count nor the index list above would notice the CHECK going.
  it("constrains the union of `documents` and ties `trashed_with` to `topic_id`", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, (_instance, state) => {
      const insert = (
        status: string,
        trashedAt: number | null,
        purgeAfter: number | null,
        trashedWith: string | null,
      ) =>
        state.storage.sql.exec(
          `INSERT INTO documents (id, topic_id, title, body, latest_revision_number, status, trashed_at, purge_after, trashed_with, version, created_at, updated_at)
           VALUES ('d', 'topic-1', 'title', '', 1, ?, ?, ?, ?, 0, 1, 1)`,
          status,
          trashedAt,
          purgeAfter,
          trashedWith,
        );
      expect(() => insert("active", 1, 1, null)).toThrow();
      expect(() => insert("trashed", null, null, null)).toThrow();
      expect(() => insert("trashed", 1, 1, "topic-2")).toThrow();
      // The legitimate set-deleted shape, for contrast.
      insert("trashed", 1, 1, "topic-1");
    });
  });

  // The actor union and the two revision-number floors are the CHECKs
  // that neither the column counts nor the index list above can see, and
  // no other test writes a row that would violate them.
  it("constrains the actor union of `document_revisions` and both revision-number floors", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, (_instance, state) => {
      const insertDocument = (id: string, latestRevisionNumber: number) =>
        state.storage.sql.exec(
          `INSERT INTO documents (id, topic_id, title, body, latest_revision_number, status, trashed_at, purge_after, trashed_with, version, created_at, updated_at)
           VALUES (?, 'topic-1', 'title', '', ?, 'active', NULL, NULL, NULL, 0, 1, 1)`,
          id,
          latestRevisionNumber,
        );
      const insertRevision = (
        id: string,
        revisionNumber: number,
        actorType: string,
        connectionId: string | null,
        clientName: string | null,
      ) =>
        state.storage.sql.exec(
          `INSERT INTO document_revisions (id, document_id, revision_number, title, body, actor_type, actor_connection_id, actor_client_name, change_reason, created_at)
           VALUES (?, 'd', ?, 'title', 'body', ?, ?, ?, '作成', 1)`,
          id,
          revisionNumber,
          actorType,
          connectionId,
          clientName,
        );

      expect(() => insertDocument("zero", 0)).toThrow();
      // The parent of every revision below, and the positive control for
      // `documents.latest_revision_number >= 1`.
      insertDocument("d", 1);

      // A user revision carrying either AI column.
      expect(() => insertRevision("r1", 1, "user", "conn-1", null)).toThrow();
      expect(() => insertRevision("r2", 1, "user", null, "client")).toThrow();
      // An AI revision missing either of them.
      expect(() => insertRevision("r3", 1, "ai_client", null, null)).toThrow();
      expect(() =>
        insertRevision("r4", 1, "ai_client", "conn-1", null),
      ).toThrow();
      // The value domain of `actor_type` itself.
      expect(() => insertRevision("r5", 1, "nonsense", null, null)).toThrow();
      expect(() => insertRevision("r6", 0, "user", null, null)).toThrow();
      // Both legitimate actors, for contrast.
      insertRevision("r7", 1, "user", null, null);
      insertRevision("r8", 2, "ai_client", "conn-1", "client");
    });
  });

  // `spec/database/index.md#source_links` calls the declared foreign keys
  // defence in depth *if* `PRAGMA foreign_keys` is on, and that pragma is
  // per connection. Whether this SQLite has it on is therefore measured
  // here rather than assumed — every claim below about a reference
  // refusing a row or cascading a delete rests on this one.
  it("refuses a child row whose declared parent is absent", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, (_instance, state) => {
      const insertRevision = (documentId: string) =>
        state.storage.sql.exec(
          `INSERT INTO document_revisions (id, document_id, revision_number, title, body, actor_type, actor_connection_id, actor_client_name, change_reason, created_at)
           VALUES ('rev-1', ?, 1, 'title', 'body', 'user', NULL, NULL, '作成', 1)`,
          documentId,
        );
      const insertLink = (documentId: string, memoId: string) =>
        state.storage.sql.exec(
          "INSERT INTO source_links (document_id, memo_id, created_at) VALUES (?, ?, 1)",
          documentId,
          memoId,
        );

      expect(() => insertRevision("no-such-document")).toThrow();
      expect(() => insertLink("no-such-document", "no-such-memo")).toThrow();

      state.storage.sql.exec(
        `INSERT INTO documents (id, topic_id, title, body, latest_revision_number, status, trashed_at, purge_after, trashed_with, version, created_at, updated_at)
         VALUES ('d', 'topic-1', 'title', '', 1, 'active', NULL, NULL, NULL, 0, 1, 1)`,
      );
      state.storage.sql.exec(
        `INSERT INTO memos (id, body, latest_revision_number, posted_at, status, trashed_at, purge_after, version, updated_at)
         VALUES ('m', 'b', 1, 1, 'active', NULL, NULL, 0, 1)`,
      );

      // One end at a time, so each of the two references is answered for.
      expect(() => insertLink("d", "no-such-memo")).toThrow();
      expect(() => insertLink("no-such-document", "m")).toThrow();

      insertRevision("d");
      insertLink("d", "m");
      expect(
        state.storage.sql
          .exec<{ n: number }>("SELECT count(*) AS n FROM document_revisions")
          .toArray()[0]?.n,
      ).toBe(1);
      expect(
        state.storage.sql
          .exec<{ n: number }>("SELECT count(*) AS n FROM source_links")
          .toArray()[0]?.n,
      ).toBe(1);
    });
  });

  // ADR-003: a hard-deleted memo leaves no trace on a topic rather than a
  // placeholder. The application layer deletes the links itself — it has
  // to, since a cascade cannot name the documents whose projection needs
  // rebuilding — and this pins the second line of that defence.
  it("carries a delete through to `document_revisions` and `source_links`", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, (_instance, state) => {
      const insertDocument = (id: string) =>
        state.storage.sql.exec(
          `INSERT INTO documents (id, topic_id, title, body, latest_revision_number, status, trashed_at, purge_after, trashed_with, version, created_at, updated_at)
           VALUES (?, 'topic-1', 'title', '', 1, 'active', NULL, NULL, NULL, 0, 1, 1)`,
          id,
        );
      const insertLink = (documentId: string) =>
        state.storage.sql.exec(
          "INSERT INTO source_links (document_id, memo_id, created_at) VALUES (?, 'm', 1)",
          documentId,
        );
      const countOf = (table: string) =>
        state.storage.sql
          .exec<{ n: number }>(`SELECT count(*) AS n FROM ${table}`)
          .toArray()[0]?.n;

      insertDocument("d1");
      insertDocument("d2");
      state.storage.sql.exec(
        `INSERT INTO memos (id, body, latest_revision_number, posted_at, status, trashed_at, purge_after, version, updated_at)
         VALUES ('m', 'b', 1, 1, 'active', NULL, NULL, 0, 1)`,
      );
      state.storage.sql.exec(
        `INSERT INTO document_revisions (id, document_id, revision_number, title, body, actor_type, actor_connection_id, actor_client_name, change_reason, created_at)
         VALUES ('rev-1', 'd1', 1, 'title', 'body', 'user', NULL, NULL, '作成', 1)`,
      );
      insertLink("d1");
      insertLink("d2");

      state.storage.sql.exec("DELETE FROM documents WHERE id = 'd1'");
      expect(countOf("document_revisions")).toBe(0);
      expect(
        state.storage.sql
          .exec<{ document_id: string }>("SELECT document_id FROM source_links")
          .toArray()
          .map((row) => row.document_id),
      ).toEqual(["d2"]);

      state.storage.sql.exec("DELETE FROM memos WHERE id = 'm'");
      expect(countOf("source_links")).toBe(0);
      expect(countOf("documents")).toBe(1);
    });
  });

  // **`documents.topic_id` carries no foreign key, deliberately**
  // (`spec/database/index.md#documents`): a document deleted on its own
  // legitimately outlives a hard-deleted topic. What makes this row's
  // acceptance mean anything is the absent-parent suite above — a
  // reference added here would start refusing the row, silently narrowing
  // what the trash can hold.
  it("leaves `documents.topic_id` without a foreign key", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec(
        `INSERT INTO documents (id, topic_id, title, body, latest_revision_number, status, trashed_at, purge_after, trashed_with, version, created_at, updated_at)
         VALUES ('d', 'no-such-topic', 'title', '', 1, 'active', NULL, NULL, NULL, 0, 1, 1)`,
      );
      expect(
        state.storage.sql
          .exec<{ n: number }>("SELECT count(*) AS n FROM documents")
          .toArray()[0]?.n,
      ).toBe(1);
    });
  });

  // `doc_revs_doc_rev_uq` is the last line of defence for a document's
  // history being linear; the index list above sees the name but not that
  // it is unique.
  it("keeps `(document_id, revision_number)` unique in `document_revisions`", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec(
        `INSERT INTO documents (id, topic_id, title, body, latest_revision_number, status, trashed_at, purge_after, trashed_with, version, created_at, updated_at)
         VALUES ('d', 'topic-1', 'title', '', 1, 'active', NULL, NULL, NULL, 0, 1, 1)`,
      );
      const insert = (id: string) =>
        state.storage.sql.exec(
          `INSERT INTO document_revisions (id, document_id, revision_number, title, body, actor_type, actor_connection_id, actor_client_name, change_reason, created_at)
           VALUES (?, 'd', 1, 'title', 'body', 'user', NULL, NULL, '作成', 1)`,
          id,
        );
      insert("rev-1");
      expect(() => insert("rev-2")).toThrow();
    });
  });

  // The composite primary key is what stops one memo from being recorded
  // twice as the source of one document, and `indexesOf` cannot see it.
  it("keeps `(document_id, memo_id)` unique in `source_links`", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, (_instance, state) => {
      // Both parents are real rows: this SQLite enforces foreign keys, so
      // a link needs a document and a memo to hang from.
      state.storage.sql.exec(
        `INSERT INTO documents (id, topic_id, title, body, latest_revision_number, status, trashed_at, purge_after, trashed_with, version, created_at, updated_at)
         VALUES ('d', 'topic-1', 'title', '', 1, 'active', NULL, NULL, NULL, 0, 1, 1)`,
      );
      state.storage.sql.exec(
        `INSERT INTO memos (id, body, latest_revision_number, posted_at, status, trashed_at, purge_after, version, updated_at)
         VALUES ('m', 'b', 1, 1, 'active', NULL, NULL, 0, 1)`,
      );
      const insert = () =>
        state.storage.sql.exec(
          "INSERT INTO source_links (document_id, memo_id, created_at) VALUES ('d', 'm', 1)",
        );
      insert();
      expect(insert).toThrow();
    });
  });

  it("records its own locator and the schema version in the single `_meta` row", async () => {
    const userId = nextUserId();
    const stub = await initialiseUserData(userId);

    await runInDurableObject(stub, (_instance, state) => {
      const rows = state.storage.sql
        .exec<{ schema_version: number; self_locator: string }>(
          "SELECT schema_version, self_locator FROM _meta",
        )
        .toArray();
      expect(rows).toHaveLength(1);
      expect(rows[0]?.schema_version).toBe(1);
      expect(rows[0]?.self_locator).toBe(userId);
    });
  });

  it("constrains the status value domains of both work tables", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, (_instance, state) => {
      expect(() =>
        state.storage.sql.exec(
          `INSERT INTO jobs (operation_key, kind, payload, payload_digest, attempt, next_run_at, status)
           VALUES ('k', 'purge-trash', '{}', '{}', 0, 1, 'nonsense')`,
        ),
      ).toThrow();
      expect(() =>
        state.storage.sql.exec(
          `INSERT INTO outbox_events (id, type, payload, aggregate_id, occurred_at, created_at, attempt, next_run_at, status)
           VALUES ('e', 't', '{}', 'a', 1, 1, 0, 1, 'nonsense')`,
        ),
      ).toThrow();
    });
  });
});

describe("Identity Directory DO schema v1", () => {
  // One business table in v1: the window and token tables are #12 and
  // `rotation_checkpoints` is #67. `operations` is never here — it
  // exists only in the User Data DO.
  it("creates exactly the four tables and nine indexes", async () => {
    const locator = nextBucket();
    const stub = await initialiseBucket(locator);

    await runInDurableObject(stub, (_instance, state) => {
      expect(tablesOf(state.storage)).toEqual([
        "_meta",
        "credential_mappings",
        "jobs",
        "outbox_events",
      ]);
      expect(indexesOf(state.storage)).toEqual([
        "cm_credential_id_uq",
        "cm_reservation_idx",
        "cm_user_idx",
        "jobs_completed_idx",
        "jobs_lease_idx",
        "jobs_runnable_idx",
        "outbox_completed_idx",
        "outbox_lease_idx",
        "outbox_runnable_idx",
      ]);
      expect(columnCount(state.storage, "credential_mappings")).toBe(25);
      expect(columnCount(state.storage, "jobs")).toBe(11);
      expect(columnCount(state.storage, "outbox_events")).toBe(13);
    });
  });

  // The version is what the fail-closed gate compares against, and
  // nothing else in the repository would catch it moving.
  it("still reports schema version 1 after the tables were added in place", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, (_instance, state) => {
      const rows = state.storage.sql
        .exec<{ schema_version: number }>("SELECT schema_version FROM _meta")
        .toArray();
      expect(rows[0]?.schema_version).toBe(1);
    });
  });
});

// Two things that are stated in code and enforced by nothing: the exported
// roster of tables, which a slice adding a table can forget to extend, and
// that the version the gate reads back is still 1. Until the first
// production deployment every slice extends v1 in place — a `2` here means
// a DO on the older build has already gone silent.
describe("the declared roster and the version the gate reads", () => {
  it("names exactly the tables the User Data plan creates, at version 1", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, (_instance, state) => {
      expect(tablesOf(state.storage)).toEqual([...USER_DATA_TABLES]);
      expect(readSchemaVersion(state.storage.sql)).toBe(1);
    });
  });

  it("names exactly the tables the Identity Directory plan creates, at version 1", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, (_instance, state) => {
      expect(tablesOf(state.storage)).toEqual([...IDENTITY_DIRECTORY_TABLES]);
      expect(readSchemaVersion(state.storage.sql)).toBe(1);
    });
  });
});
