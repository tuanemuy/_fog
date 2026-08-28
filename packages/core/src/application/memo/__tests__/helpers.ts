import { runInDurableObject } from "cloudflare:test";
import type { RequestContainer } from "@repo/core/application/di/types";
import type { UserDataUnitOfWorkContext } from "@repo/core/application/execution/unitOfWork";
import { Actor, UserId } from "@repo/core/domain/identity/valueObject";
import { Memo } from "@repo/core/domain/memo/entity";
import {
  initialiseUserData,
  seamOf,
} from "../../../adapters/cloudflare/__tests__/helpers";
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
