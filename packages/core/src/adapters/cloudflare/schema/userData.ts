import type { UserDataJobKind } from "@repo/core/application/delivery/types";
import {
  applyAsyncWorkTables,
  applyMetaTable,
  type MigrationPlan,
  type MigrationSeedableJobKind,
} from "./plan";

/**
 * User Data DO, schema v1 — the fifteen declared tables:
 * `account`, `user_settings`, `credential_locators`, `memos`,
 * `memo_revisions`, `topics`, `documents`, `document_revisions`,
 * `source_links`, `search_entries`, `search_fts`, `jobs`,
 * `outbox_events`, `operations`, `_meta` — plus the four shadow tables
 * SQLite creates for the FTS5 virtual one (see {@link USER_DATA_TABLES}).
 *
 * `migration_progress` is still absent; it belongs to the slice that owns
 * it. Until the first production deployment those slices **extend v1 in
 * place** rather than adding a v2 (see {@link MigrationPlan}).
 */
function applyV1(sql: SqlStorage): void {
  applyAsyncWorkTables(sql);

  // Eight columns, one row. The single-row property is structural, as it
  // is for `_meta`: the initialisation branch is the only thing that
  // inserts, and it runs once, while the table is empty.
  //
  // `version` is carried and never used. No operation in this spec
  // conditions on it or advances it — `session_epoch` and
  // `reset_version` are monotonic counters written by single statements,
  // and the one conditional update (`status`) conditions on `status`.
  // The column stays so that "an aggregate root has a `version`" holds
  // across every table without an exception to remember.
  //
  // `caller_token` is written exactly once, while the account is
  // initialised, and cleared only by a completed withdrawal. It is the
  // sole material behind the caller binding on every operation the
  // directory side issues back into this object, so clearing it early
  // makes those operations permanently unissuable.
  sql.exec(`CREATE TABLE IF NOT EXISTS account (
    status TEXT NOT NULL CHECK (status IN ('active','deleting','deleted')),
    session_epoch INTEGER NOT NULL,
    deleted_at INTEGER,
    caller_token TEXT,
    reset_version INTEGER NOT NULL,
    version INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    CHECK (
      (status = 'deleted' AND deleted_at IS NOT NULL) OR
      (status <> 'deleted' AND deleted_at IS NULL)
    )
  )`);

  // Four columns, one row, single-row on the same structural terms as
  // `account`: both are written by the initialisation branch, in the same
  // transaction, and nothing else inserts.
  //
  // The credential summary is **not** here. `User.credentials` is a
  // projection of `credential_locators`, so a column would be a second
  // copy of an answer the directory side already owns.
  //
  // `version` is the one OCC column of this Durable Object that is
  // actually conditioned on: `UserSettingsRepository.save` updates
  // `WHERE version = ?` and reads the matched-row count back.
  sql.exec(`CREATE TABLE IF NOT EXISTS user_settings (
    trash_retention_days INTEGER NOT NULL CHECK (trash_retention_days >= 1),
    version INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`);

  // Eleven columns. The primary key is `(credential_id, generation)` and
  // there is **no surrogate `id`**: identity is the generation-independent
  // credential plus the generation, and a second key would make two
  // authorities over the same thing.
  //
  // `status` has one value. Removal is a physical delete, so a `revoked`
  // state would only split "rows that count" into two predicates.
  //
  // The reachability check reads `credential_id` alone. While the
  // routing key rotates one credential has a row per generation, so the
  // number of login methods is the count of **distinct** `credential_id`
  // among rows with `usable_for_login = 1`, never the row count.
  sql.exec(`CREATE TABLE IF NOT EXISTS credential_locators (
    credential_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('email','sso')),
    hmac TEXT NOT NULL,
    generation INTEGER NOT NULL,
    bucket_index INTEGER NOT NULL,
    credential_version INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status = 'active'),
    usable_for_login INTEGER NOT NULL,
    label TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (credential_id, generation)
  )`);
  // Stops one canonical value from resolving to two credential
  // identities. The implicit index behind the composite primary key
  // cannot be named, so it is not created here.
  sql.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS cl_hmac_uq ON credential_locators (kind, hmac, generation)",
  );

  // Seven columns. `target_locators` is never emptied — not even when a
  // clean-up finishes and writes `phase='done'` — because it is the
  // material a later recovery reads (`spec/recovery/index.md`).
  //
  // The `kind` value domain is five tokens and that is all of them.
  // No writer exists here for `credential-change` or `withdrawal`: both
  // stages belong to sagas outside this slice.
  sql.exec(`CREATE TABLE IF NOT EXISTS operations (
    operation_id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('signup','link','unlink','credential-change','withdrawal')),
    payload_digest TEXT NOT NULL,
    phase TEXT NOT NULL,
    target_locators TEXT,
    terminal_reason TEXT,
    created_at INTEGER NOT NULL
  )`);

  applyMemoTables(sql);
  // After `applyMemoTables`, and that order is load-bearing:
  // `source_links.memo_id` references `memos(id)`.
  applyKnowledgeTables(sql);
  applySearchTables(sql);

  applyMetaTable(sql);
}

/**
 * `memos` + `memo_revisions` — the memo aggregate.
 *
 * The discriminated union of the domain is carried by a `CHECK` rather
 * than by two tables: being `trashed` and holding a `purge_after` are the
 * same fact, and the constraint is what stops a row from claiming one
 * without the other.
 *
 * `memos_timeline_idx` is partial on `status = 'active'` and ordered
 * `(posted_at DESC, id DESC)` because that pair *is* the cursor: paging
 * compares the row value `(posted_at, id)` against it in both directions,
 * and the `id` leg is what makes memos posted in the same millisecond
 * order stably instead of drifting between pages. The `keyword` filter is
 * a `LIKE` evaluated inside that index range — it is **not** full-text
 * search, which is a separate contract (`SearchIndexPort.query`).
 *
 * `memo_revisions` has no surrogate id: identity is
 * `(memo_id, revision_number)`, and that composite primary key is the last
 * line of defence for history being linear. `actor_client_name` is a
 * display snapshot, so a revision keeps naming the AI client it was
 * written by even after that connection is renamed or revoked;
 * `Actor.userId` is not a column at all, since the Durable Object's own
 * identity supplies it on rehydration.
 */
function applyMemoTables(sql: SqlStorage): void {
  sql.exec(`CREATE TABLE IF NOT EXISTS memos (
    id TEXT PRIMARY KEY,
    body TEXT NOT NULL,
    latest_revision_number INTEGER NOT NULL CHECK (latest_revision_number >= 1),
    posted_at INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('active','trashed')),
    trashed_at INTEGER,
    purge_after INTEGER,
    version INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    CHECK (
      (status = 'active'  AND trashed_at IS NULL     AND purge_after IS NULL) OR
      (status = 'trashed' AND trashed_at IS NOT NULL AND purge_after IS NOT NULL)
    )
  )`);
  sql.exec(
    `CREATE INDEX IF NOT EXISTS memos_timeline_idx ON memos (posted_at DESC, id DESC) WHERE status = 'active'`,
  );
  sql.exec(
    `CREATE INDEX IF NOT EXISTS memos_trash_idx ON memos (trashed_at DESC) WHERE status = 'trashed'`,
  );
  sql.exec(
    `CREATE INDEX IF NOT EXISTS memos_purge_idx ON memos (purge_after) WHERE status = 'trashed'`,
  );

  sql.exec(`CREATE TABLE IF NOT EXISTS memo_revisions (
    memo_id TEXT NOT NULL REFERENCES memos(id) ON DELETE CASCADE,
    revision_number INTEGER NOT NULL CHECK (revision_number >= 1),
    actor_type TEXT NOT NULL CHECK (actor_type IN ('user','ai_client')),
    actor_connection_id TEXT,
    actor_client_name TEXT,
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (memo_id, revision_number),
    CHECK (
      (actor_type = 'user'
        AND actor_connection_id IS NULL AND actor_client_name IS NULL)
      OR
      (actor_type = 'ai_client'
        AND actor_connection_id IS NOT NULL AND actor_client_name IS NOT NULL)
    )
  )`);
}

/**
 * `topics` + `documents` + `document_revisions` + `source_links` — the
 * knowledge aggregates.
 *
 * Each discriminated union is carried by a `CHECK` rather than by extra
 * tables, on the same terms as `memos`: being `trashed` and holding a
 * `purge_after` are the same fact. `topics` adds `was_archived` to that
 * group, because which state a restore returns to is remembered at
 * deletion time and is meaningless outside the trash.
 *
 * **`documents.topic_id` carries no foreign key, deliberately**
 * (`spec/database/index.md#documents`). A document deleted on its own
 * legitimately outlives a hard-deleted topic — the restore path picks a new
 * one with `moveToTopic` — so `CASCADE` would delete data the user never
 * asked to lose, `RESTRICT` would block a legitimate topic deletion, and
 * `SET NULL` is closed off by `NOT NULL`. What keeps an *active*
 * document's topic real is the usecase layer: creation verifies the topic
 * and touches it, which serialises the write against a concurrent trash
 * through OCC.
 *
 * The second `CHECK` on `documents` is invariant 8: a `trashed_with` that
 * names anything but the document's own topic would make a set restore
 * pick up a document the set never contained.
 *
 * `doc_revs_doc_rev_uq` is the last line of defence for history being
 * linear, and it is a **named** index rather than a `UNIQUE` constraint so
 * that the schema assertion can see it — an unnamed implicit index is
 * filtered out of `sqlite_master` there.
 *
 * `source_links` has no surrogate key: identity is
 * `(document_id, memo_id)`, and the composite primary key is what stops the
 * same pair from being stored twice. Its foreign keys are
 * defence-in-depth; the primary erasure on a hard delete is issued by the
 * application layer, which has to know the affected rows in order to remake
 * their search entries and cannot learn them from a cascade.
 */
function applyKnowledgeTables(sql: SqlStorage): void {
  sql.exec(`CREATE TABLE IF NOT EXISTS topics (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    status TEXT NOT NULL CHECK (status IN ('active','archived','trashed')),
    trashed_at INTEGER,
    purge_after INTEGER,
    was_archived INTEGER,
    version INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    CHECK (
      (status IN ('active','archived')
        AND trashed_at IS NULL AND purge_after IS NULL AND was_archived IS NULL)
      OR
      (status = 'trashed'
        AND trashed_at IS NOT NULL AND purge_after IS NOT NULL
        AND was_archived IS NOT NULL AND was_archived IN (0, 1))
    )
  )`);
  // `(status, name)` and in that order: the list is drawn as the active
  // topics followed by the completed ones, so one scan of this index
  // produces both sections already sorted.
  sql.exec(
    "CREATE INDEX IF NOT EXISTS topics_live_idx ON topics (status, name)",
  );
  sql.exec(
    `CREATE INDEX IF NOT EXISTS topics_trash_idx ON topics (trashed_at DESC) WHERE status = 'trashed'`,
  );
  sql.exec(
    `CREATE INDEX IF NOT EXISTS topics_purge_idx ON topics (purge_after) WHERE status = 'trashed'`,
  );

  sql.exec(`CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    topic_id TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    latest_revision_number INTEGER NOT NULL CHECK (latest_revision_number >= 1),
    status TEXT NOT NULL CHECK (status IN ('active','trashed')),
    trashed_at INTEGER,
    purge_after INTEGER,
    trashed_with TEXT,
    version INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    CHECK (
      (status = 'active'
        AND trashed_at IS NULL AND purge_after IS NULL AND trashed_with IS NULL) OR
      (status = 'trashed'
        AND trashed_at IS NOT NULL AND purge_after IS NOT NULL)
    ),
    CHECK (trashed_with IS NULL OR trashed_with = topic_id)
  )`);
  sql.exec(
    `CREATE INDEX IF NOT EXISTS docs_topic_active_idx ON documents (topic_id) WHERE status = 'active'`,
  );
  sql.exec(
    `CREATE INDEX IF NOT EXISTS docs_topic_trashed_idx ON documents (topic_id) WHERE status = 'trashed'`,
  );
  sql.exec(
    `CREATE INDEX IF NOT EXISTS docs_trash_idx ON documents (trashed_at DESC) WHERE status = 'trashed'`,
  );
  sql.exec(
    `CREATE INDEX IF NOT EXISTS docs_purge_idx ON documents (purge_after) WHERE status = 'trashed'`,
  );
  sql.exec(
    `CREATE INDEX IF NOT EXISTS docs_updated_idx ON documents (updated_at DESC) WHERE status = 'active'`,
  );

  sql.exec(`CREATE TABLE IF NOT EXISTS document_revisions (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    revision_number INTEGER NOT NULL CHECK (revision_number >= 1),
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    actor_type TEXT NOT NULL CHECK (actor_type IN ('user','ai_client')),
    actor_connection_id TEXT,
    actor_client_name TEXT,
    change_reason TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    CHECK (
      (actor_type = 'user'
        AND actor_connection_id IS NULL AND actor_client_name IS NULL)
      OR
      (actor_type = 'ai_client'
        AND actor_connection_id IS NOT NULL AND actor_client_name IS NOT NULL)
    )
  )`);
  sql.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS doc_revs_doc_rev_uq ON document_revisions (document_id, revision_number)",
  );

  sql.exec(`CREATE TABLE IF NOT EXISTS source_links (
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    memo_id TEXT NOT NULL REFERENCES memos(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (document_id, memo_id)
  )`);
  // The primary key already serves `document_id → memos`; this is the
  // other direction, which has no prefix to ride on.
  sql.exec(
    "CREATE INDEX IF NOT EXISTS source_links_memo_idx ON source_links (memo_id)",
  );
}

/**
 * `search_entries` + `search_fts` — the search projection.
 *
 * **`rowid INTEGER PRIMARY KEY` is not a stylistic choice.** It is a true
 * rowid alias, so the value is not renumbered by a `VACUUM`, and
 * `search_fts` names it as its `content_rowid`: the delete command the
 * projection issues has to be handed a stable INTEGER rowid. The `id`
 * column (a `MemoId` / `DocumentId`) is separate, and its uniqueness is
 * taken by the **named** index below rather than by a column constraint —
 * writing `UNIQUE` on the column would add a second, unnameable index over
 * the same column.
 *
 * `search_fts` is **external-content**: it indexes `title` / `body` and
 * stores neither, reading them back from `search_entries` by rowid. That
 * is also why it is not populated when created, and why every write goes
 * through `search/projection.ts` — see that module for the delete command
 * form that external content requires.
 *
 * The `rowid` never leaves the Durable Object: what identifies an entry
 * outside it is `id`.
 */
function applySearchTables(sql: SqlStorage): void {
  sql.exec(`CREATE TABLE IF NOT EXISTS search_entries (
    rowid INTEGER PRIMARY KEY,
    id TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('memo','document')),
    topic_id TEXT,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    timestamp INTEGER NOT NULL,
    source_ids TEXT NOT NULL
  )`);
  sql.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS search_entries_id_uq ON search_entries (id)",
  );
  sql.exec(
    "CREATE INDEX IF NOT EXISTS search_entries_topic_idx ON search_entries (topic_id) WHERE topic_id IS NOT NULL",
  );
  sql.exec(
    "CREATE INDEX IF NOT EXISTS search_entries_order_idx ON search_entries (timestamp DESC, type, id)",
  );

  sql.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS search_fts USING fts5(
    title,
    body,
    content='search_entries',
    content_rowid='rowid',
    tokenize='trigram'
  )`);
}

/**
 * The seedable kinds are intersected with this class's own `jobs.kind`
 * roster, so which kinds the gate may seed is derived from the roster
 * rather than restated next to it.
 */
export type UserDataMigrationJobKind = Extract<
  UserDataJobKind,
  MigrationSeedableJobKind
>;

export const USER_DATA_MIGRATION_PLAN: MigrationPlan<UserDataMigrationJobKind> =
  {
    targetVersion: 1,
    steps: [{ version: 1, apply: applyV1 }],
  };

/**
 * Every table the plan leaves behind, in `sqlite_master` order.
 *
 * **The four `search_fts_*` entries are not declared DDL.** SQLite creates
 * them for the FTS5 virtual table and owns their contents; they are listed
 * because the roster is compared against what the object actually holds,
 * and a roster that quietly omitted them would have to be maintained
 * alongside a filter that hid them.
 *
 * **For comparing against observation only — never iterate it to issue DDL
 * or DML.** Dropping, emptying or exporting the four SQLite owns corrupts
 * the index without raising anything. A path that has to walk the tables
 * (recovery, export) needs a roster of its own that names what it may
 * touch.
 */
export const USER_DATA_TABLES = [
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
] as const;
