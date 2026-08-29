import { isBusinessRuleError } from "@repo/core/domain/error";
import { Actor, UserId } from "@repo/core/domain/identity/valueObject";
import { describe, expect, it } from "vitest";
import { isNotFoundError, isSystemError } from "../../errors";
import { postMemo } from "../../memo/postMemo";
import { createDocument } from "../createDocument";
import { createTopic } from "../createTopic";
import { listDocumentsReferencingMemo } from "../listDocumentsReferencingMemo";
import {
  capture,
  hardDeleteDocument,
  hideTable,
  seedDocument,
  seedSourceLink,
  trashMemo,
  withAccount,
} from "./helpers";

async function withTopic() {
  const { container, userId } = await withAccount();
  const topic = await createTopic({
    container,
    input: { userId, name: "ブランド刷新" },
  });
  return { container, userId, topicId: topic.id };
}

type Fixture = Awaited<ReturnType<typeof withTopic>>;

async function post(fixture: Fixture, body: string): Promise<string> {
  const { memo } = await postMemo({
    container: fixture.container,
    input: { body, actor: Actor.user(UserId.create(fixture.userId)) },
  });
  return memo.id;
}

async function writeDocument(
  fixture: Fixture,
  title: string,
  sourceMemoIds: readonly string[],
) {
  return createDocument({
    container: fixture.container,
    input: {
      userId: fixture.userId,
      actor: Actor.user(UserId.create(fixture.userId)),
      topicId: fixture.topicId,
      title,
      body: "本文",
      sourceMemoIds,
    },
  });
}

function read(fixture: Fixture, memoId: string) {
  return listDocumentsReferencingMemo({
    container: fixture.container,
    input: { userId: fixture.userId, memoId },
  });
}

describe("listDocumentsReferencingMemo", () => {
  // TC-listDocumentsReferencingMemo-001.
  it("returns each referencing document with its title and its topic", async () => {
    const fixture = await withTopic();
    const memoId = await post(fixture, "引用元");
    const first = await writeDocument(fixture, "サイト構成の方針", [memoId]);
    const second = await writeDocument(fixture, "ロゴ検討の経緯", [memoId]);

    const { documents } = await read(fixture, memoId);

    expect(
      documents.map((document) => [document.documentId, document.title]).sort(),
    ).toEqual(
      [
        [first.id, "サイト構成の方針"],
        [second.id, "ロゴ検討の経緯"],
      ].sort(),
    );
    for (const document of documents) {
      expect(document.topicId).toBe(fixture.topicId);
      expect(document.deleted).toBe(false);
      expect(document.linkedAt).toBeInstanceOf(Date);
    }
  });

  // TC-listDocumentsReferencingMemo-002. A soft-deleted document keeps its
  // place in the trail and says so, so the screen can refuse to lead there.
  it("keeps a soft-deleted reference and marks it", async () => {
    const fixture = await withTopic();
    const memoId = await post(fixture, "引用元");
    const alive = await writeDocument(fixture, "生きているドキュメント", [
      memoId,
    ]);
    await seedDocument(fixture.userId, {
      id: "doc-trashed",
      topicId: fixture.topicId,
      title: "捨てたドキュメント",
      status: "trashed",
    });
    await seedSourceLink(fixture.userId, "doc-trashed", memoId);

    const { documents } = await read(fixture, memoId);

    expect(
      documents
        .map((document) => [document.documentId, document.deleted])
        .sort(),
    ).toEqual(
      [
        [alive.id, false],
        ["doc-trashed", true],
      ].sort(),
    );
  });

  // TC-listDocumentsReferencingMemo-003. A hard-deleted document took its
  // links with it (ADR-003), so nothing is owed a placeholder.
  it("drops a hard-deleted reference", async () => {
    const fixture = await withTopic();
    const memoId = await post(fixture, "引用元");
    const alive = await writeDocument(fixture, "残るドキュメント", [memoId]);
    const doomed = await writeDocument(fixture, "消えるドキュメント", [memoId]);
    await hardDeleteDocument(fixture.userId, doomed.id);

    expect(
      (await read(fixture, memoId)).documents.map(
        (document) => document.documentId,
      ),
    ).toEqual([alive.id]);
  });

  // TC-listDocumentsReferencingMemo-004. A memo nothing points at is an
  // empty list and not an error.
  it("answers with an empty list for a memo nothing cites", async () => {
    const fixture = await withTopic();
    const memoId = await post(fixture, "誰も引用していないメモ");

    expect((await read(fixture, memoId)).documents).toEqual([]);
  });

  // TC-listDocumentsReferencingMemo-006. The memo's own state is read
  // including the trash, so a memo in the bin still shows its trail —
  // which is why this entry is never wired to an AI surface.
  it("answers for a memo that is in the trash", async () => {
    const fixture = await withTopic();
    const memoId = await post(fixture, "引用元");
    const created = await writeDocument(fixture, "サイト構成の方針", [memoId]);
    await trashMemo(fixture.userId, memoId);

    expect(
      (await read(fixture, memoId)).documents.map(
        (document) => document.documentId,
      ),
    ).toEqual([created.id]);
  });

  // TC-listDocumentsReferencingMemo-007 / 008.
  it("refuses a memo that is not there", async () => {
    const fixture = await withTopic();
    expect(
      isNotFoundError(await capture(() => read(fixture, "memo-gone"))),
    ).toBe(true);
  });

  it("refuses a memo that belongs to somebody else", async () => {
    const stranger = await withTopic();
    const theirs = await post(stranger, "他人のメモ");
    const fixture = await withTopic();

    expect(isNotFoundError(await capture(() => read(fixture, theirs)))).toBe(
      true,
    );
  });

  // TC-listDocumentsReferencingMemo-009.
  it("refuses a blank id as a value violation", async () => {
    const fixture = await withTopic();

    expect(isBusinessRuleError(await capture(() => read(fixture, "")))).toBe(
      true,
    );
  });

  // TC-listDocumentsReferencingMemo-010.
  it("translates a storage failure into SystemError(DatabaseError)", async () => {
    const fixture = await withTopic();
    const memoId = await post(fixture, "引用元");
    await writeDocument(fixture, "サイト構成の方針", [memoId]);
    await hideTable(fixture.userId, "source_links");

    const raised = await capture(() => read(fixture, memoId));

    expect(isSystemError(raised)).toBe(true);
    if (!isSystemError(raised)) throw new Error("unreachable");
    expect(raised.code).toBe("DATABASE_ERROR");
  });
});
