import { runInDurableObject } from "cloudflare:test";
import type { RequestContainer } from "@repo/core/application/di/types";
import type { UserDataUnitOfWorkContext } from "@repo/core/application/execution/unitOfWork";
import { Actor, UserId } from "@repo/core/domain/identity/valueObject";
import { Memo } from "@repo/core/domain/memo/entity";
import {
  initialiseUserData,
  seamOf,
} from "../../../adapters/cloudflare/__tests__/helpers";
import { createDocument } from "../../knowledge/createDocument";
import { createTopic } from "../../knowledge/createTopic";
import {
  createTestContainer,
  inUserDataStorage,
  userDataStub,
} from "../../identity/__tests__/helpers";

export {
  capture,
  createTestContainer,
  inUserDataStorage,
  userDataStub,
} from "../../identity/__tests__/helpers";
export {
  hardDeleteDocument,
  seedDocument,
  seedSourceLink,
} from "../../knowledge/__tests__/helpers";

// A Durable Object is its name, so a fresh name is a fresh, empty object.
// The per-module prefix keeps two suites in one isolate from addressing
// the same one.
const SUITE = crypto.randomUUID().slice(0, 8);
let account = 0;

/**
 * An initialised User Data DO and a container pointed at it.
 *
 * The schema gate is driven directly rather than by registering through
 * the identity saga: no memo path reads the account or settings rows, and
 * paying for a four-phase saga per case buys nothing these suites measure.
 * `initialiseUserData` is the same seam the adapter suites use, and it is
 * the production gate — only its `allowInitialize` branch is taken, which
 * production reserves for `initialize-account`.
 */
export async function withAccount(): Promise<{
  container: RequestContainer;
  userId: string;
}> {
  account += 1;
  const userId = `memo-${SUITE}-${account}`;
  await initialiseUserData(userId);
  return { container: createTestContainer(), userId };
}

let seed = 0;

/**
 * Writes one memo per entry, at the `postedAt` the caller chose for it —
 * the spacing between them is the caller's alone, nothing here nudges an
 * instant. Entries are expected oldest first, and the ids come back
 * reversed into **timeline order** (newest first) so an expectation reads
 * the way the screen does.
 *
 * `postedAt` is an argument because the posting entry reads the object's
 * own clock, and every paging property under test is about memos at
 * *different* instants. Going through `MemoRepository` rather than raw
 * SQL is what keeps the search entry in step with the row, so the same
 * fixture serves the projection suites.
 *
 * The whole fixture goes in one unit of work rather than one per memo: a
 * page-sized timeline costs a hundred round trips written the other way,
 * which is enough to time a case out under a loaded suite.
 */
export async function seedTimeline(
  userId: string,
  entries: readonly Readonly<{ body: string; postedAt: Date }>[],
): Promise<string[]> {
  const seeded = entries.map((entry) => {
    seed += 1;
    return { ...entry, id: `memo-${seed.toString().padStart(6, "0")}` };
  });
  await runInDurableObject(userDataStub(userId), async (instance) => {
    await seamOf<UserDataUnitOfWorkContext>(instance).runUnitOfWork((ctx) => {
      for (const entry of seeded) {
        const { memo, initialRevision } = Memo.create(
          {
            id: entry.id,
            userId,
            body: entry.body,
            actor: Actor.user(UserId.create(userId)),
          },
          entry.postedAt,
        );
        ctx.memoRepository.insert(memo);
        ctx.memoRepository.insertRevision(initialRevision);
      }
    });
  });
  return seeded.map((entry) => entry.id).reverse();
}

/**
 * Moves a memo to the trash by writing the columns directly.
 *
 * `MemoRepository.save` belongs to the slice that owns soft delete, so
 * there is no port call to make here; what these suites need is only the
 * stored state a trashed memo has, as a fixture.
 */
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

export function actorOf(userId: string) {
  return Actor.user(UserId.create(userId));
}

/**
 * One topic and, inside it, a document per entry citing the memos that
 * entry names — written through the write path, so the rows and the links
 * are the ones production leaves.
 *
 * The three timeline entries each resolve the trail for themselves, so a
 * fixture with links is what tells a wired entry from an unwired one; the
 * topic id comes back for the cases that then place a document of their
 * own beside these.
 */
export async function seedSourceDocuments(
  container: RequestContainer,
  userId: string,
  documents: readonly Readonly<{
    title: string;
    sourceMemoIds: readonly string[];
  }>[],
): Promise<{ topicId: string; documentIds: string[] }> {
  const topic = await createTopic({
    container,
    input: { userId, name: "出典のトピック" },
  });
  const documentIds: string[] = [];
  for (const document of documents) {
    const created = await createDocument({
      container,
      input: {
        userId,
        actor: actorOf(userId),
        topicId: topic.id,
        title: document.title,
        body: "本文",
        sourceMemoIds: document.sourceMemoIds,
      },
    });
    documentIds.push(created.id);
  }
  return { topicId: topic.id, documentIds };
}

export type RevisionRow = Readonly<{
  memo_id: string;
  revision_number: number;
  actor_type: string;
  actor_connection_id: string | null;
  actor_client_name: string | null;
  body: string;
  created_at: number;
}>;

export async function revisionRowsOf(
  userId: string,
  memoId: string,
): Promise<RevisionRow[]> {
  return inUserDataStorage(userId, (storage) =>
    storage.sql
      .exec<RevisionRow>(
        "SELECT * FROM memo_revisions WHERE memo_id = ? ORDER BY revision_number",
        memoId,
      )
      .toArray(),
  );
}

/**
 * Writes the rows an AI client's edit would have left, by hand.
 *
 * **There is no usecase that produces one.** `update_memo` is the AI
 * surface's, and that surface is a different slice — but the *reading*
 * side of an AI-written revision ships here: the history list names the
 * client, the diff carries it, and the conflict warning says who got
 * there first. Those are exactly the assertions that have nothing to
 * assert without a row of this shape.
 *
 * Deliberately raw SQL rather than a port call: the search projection is
 * not touched, so a suite that also measures the index is measuring the
 * writes its own usecase made and not this fixture's.
 */
export async function applyAiEdit(
  userId: string,
  memoId: string,
  edit: Readonly<{ body: string; clientName: string; connectionId?: string }>,
): Promise<number> {
  return inUserDataStorage(userId, (storage) => {
    const current = storage.sql
      .exec<{ latest_revision_number: number }>(
        "SELECT latest_revision_number FROM memos WHERE id = ?",
        memoId,
      )
      .toArray()[0];
    if (current === undefined) throw new Error(`No such memo: ${memoId}`);
    const revisionNumber = current.latest_revision_number + 1;
    const at = Date.now();
    storage.sql.exec(
      `INSERT INTO memo_revisions (
         memo_id, revision_number, actor_type,
         actor_connection_id, actor_client_name, body, created_at
       ) VALUES (?, ?, 'ai_client', ?, ?, ?, ?)`,
      memoId,
      revisionNumber,
      edit.connectionId ?? "conn-1",
      edit.clientName,
      edit.body,
      at,
    );
    storage.sql.exec(
      `UPDATE memos
       SET body = ?, latest_revision_number = ?, version = version + 1, updated_at = ?
       WHERE id = ?`,
      edit.body,
      revisionNumber,
      at,
      memoId,
    );
    return revisionNumber;
  });
}

/**
 * The value written into `search_entries.body` to see whether the
 * projection ran.
 *
 * Re-projecting an unchanged memo keeps the same rowid and writes the same
 * text, so "the entry is what it was" cannot distinguish a projection that
 * ran from one that did not. A value only the projection would overwrite
 * can.
 */
export const PROJECTION_MARK = "__projection-mark__";

/**
 * Writes the mark into the column the projection owns.
 *
 * **This deliberately desynchronises `search_entries` from `search_fts`**:
 * the base row is rewritten without the delete-and-add command that keeps
 * the index in step with it. A case using this must therefore not also
 * assert what a full-text search finds — the mark is for the no-op path,
 * where the question is only whether the projection ran at all.
 */
export async function markSearchEntry(
  userId: string,
  id: string,
): Promise<void> {
  await inUserDataStorage(userId, (storage) => {
    storage.sql.exec(
      "UPDATE search_entries SET body = ? WHERE id = ?",
      PROJECTION_MARK,
      id,
    );
  });
}

/** Renames a table out from under the writes, so the next one throws. */
export async function hideTable(userId: string, table: string): Promise<void> {
  await inUserDataStorage(userId, (storage) => {
    storage.sql.exec(`ALTER TABLE ${table} RENAME TO ${table}_hidden`);
  });
}

function matchArgument(term: string): string {
  return `"${term.replace(/"/g, '""')}"`;
}

/**
 * The ids the full-text index answers with for a term.
 *
 * The index is external-content, so a match is resolved back through
 * `search_entries` by rowid. **Scoped to entries that are still there**:
 * a stale term left over a surviving entry answers with its id, but the
 * join drops every match whose `search_entries` row is gone, so an
 * orphaned term is invisible here — it answers `[]` either way. Use
 * {@link indexedRowids} for anything asserted after a removal or a
 * rollback.
 *
 * The tokenizer is trigram, so a term shorter than three characters is
 * not a query it can answer.
 */
export async function searchIndexHits(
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
        matchArgument(term),
      )
      .toArray()
      .map((row) => row.id),
  );
}

/**
 * What the index answers for a term on its own, with no content table in
 * the query.
 *
 * An external-content table resolves a rowid from the index alone, so this
 * still answers after the base row is gone — which is the only way an
 * orphaned term is observable at all.
 */
export async function indexedRowids(
  userId: string,
  term: string,
): Promise<number[]> {
  return inUserDataStorage(userId, (storage) =>
    storage.sql
      .exec<{ rowid: number }>(
        "SELECT rowid FROM search_fts WHERE search_fts MATCH ? ORDER BY rowid",
        matchArgument(term),
      )
      .toArray()
      .map((row) => row.rowid),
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
