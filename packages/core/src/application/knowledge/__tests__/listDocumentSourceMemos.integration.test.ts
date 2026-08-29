import { isBusinessRuleError } from "@repo/core/domain/error";
import { Actor, UserId } from "@repo/core/domain/identity/valueObject";
import { KnowledgeErrorCode } from "@repo/core/domain/knowledge/errorCode";
import { describe, expect, it } from "vitest";
import { isNotFoundError, isSystemError } from "../../errors";
import { editMemo } from "../../memo/editMemo";
import { postMemo } from "../../memo/postMemo";
import { createDocument } from "../createDocument";
import { createTopic } from "../createTopic";
import { listDocumentSourceMemos } from "../listDocumentSourceMemos";
import {
  capture,
  hardDeleteMemo,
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
  sourceMemoIds: readonly string[],
) {
  return createDocument({
    container: fixture.container,
    input: {
      userId: fixture.userId,
      actor: Actor.user(UserId.create(fixture.userId)),
      topicId: fixture.topicId,
      title: "サイト構成の方針",
      body: "本文",
      sourceMemoIds,
    },
  });
}

function read(fixture: Fixture, documentId: string) {
  return listDocumentSourceMemos({
    container: fixture.container,
    input: { userId: fixture.userId, documentId },
  });
}

describe("listDocumentSourceMemos", () => {
  // TC-listDocumentSourceMemos-001.
  it("returns each source with its text, its instant and when it was cited", async () => {
    const fixture = await withTopic();
    const first = await post(fixture, "ワイヤーフレームの構成");
    const second = await post(fixture, "事例ページの方針");
    const created = await writeDocument(fixture, [first, second]);

    const { sourceMemos } = await read(fixture, created.id);

    expect(sourceMemos.map((source) => source.memoId).sort()).toEqual(
      [first, second].sort(),
    );
    for (const source of sourceMemos) {
      expect(source.deleted).toBe(false);
      expect(source.postedAt).toBeInstanceOf(Date);
      // The link was made when the document was, which is what lets the
      // screen say「いつ紐付けたか」without a column of its own.
      expect(source.linkedAt).toEqual(created.createdAt);
    }
    expect(sourceMemos.find((source) => source.memoId === first)?.snippet).toBe(
      "ワイヤーフレームの構成",
    );
  });

  // TC-listDocumentSourceMemos-002. A source link points at the memo and
  // never at one of its revisions, so an edited memo reads as it is now —
  // what it said at the time is in its own history.
  it("shows a memo edited after the citation as it stands now", async () => {
    const fixture = await withTopic();
    const memoId = await post(fixture, "初版の本文");
    const created = await writeDocument(fixture, [memoId]);
    await editMemo({
      container: fixture.container,
      input: {
        memoId,
        body: "書き直した本文",
        expectedVersion: 0,
        actor: Actor.user(UserId.create(fixture.userId)),
      },
    });

    const { sourceMemos } = await read(fixture, created.id);

    expect(sourceMemos[0]?.snippet).toBe("書き直した本文");
  });

  // TC-listDocumentSourceMemos-003. A soft-deleted memo keeps its place so
  // the trail still reads, and says so, so the screen can refuse to lead
  // anywhere.
  it("keeps a soft-deleted source and marks it", async () => {
    const fixture = await withTopic();
    const alive = await post(fixture, "生きているメモ");
    const doomed = await post(fixture, "捨てるメモ");
    const created = await writeDocument(fixture, [alive, doomed]);
    await trashMemo(fixture.userId, doomed);

    const { sourceMemos } = await read(fixture, created.id);

    expect(
      sourceMemos.map((source) => [source.memoId, source.deleted]).sort(),
    ).toEqual(
      [
        [alive, false],
        [doomed, true],
      ].sort(),
    );
  });

  // TC-listDocumentSourceMemos-004 / 005. A hard-deleted memo took its
  // link with it (ADR-003), so no placeholder is owed — and every source
  // going that way leaves an empty list rather than an error.
  it("drops a hard-deleted source and can end up with none", async () => {
    const fixture = await withTopic();
    const alive = await post(fixture, "生きているメモ");
    const doomed = await post(fixture, "消えるメモ");
    const created = await writeDocument(fixture, [alive, doomed]);

    await hardDeleteMemo(fixture.userId, doomed);
    expect((await read(fixture, created.id)).sourceMemos).toHaveLength(1);

    await hardDeleteMemo(fixture.userId, alive);
    expect((await read(fixture, created.id)).sourceMemos).toEqual([]);
  });

  // TC-listDocumentSourceMemos-006. A document written from nothing is a
  // legitimate one, so zero sources is an empty list and not an error.
  it("answers with an empty list for a document that cites nothing", async () => {
    const fixture = await withTopic();
    const created = await writeDocument(fixture, []);

    expect((await read(fixture, created.id)).sourceMemos).toEqual([]);
  });

  // TC-listDocumentSourceMemos-008. Existence is decided including the
  // trash, so a document in the bin still shows what it was written from —
  // which is exactly why this entry is never wired to an AI surface.
  it("answers for a document that is in the trash", async () => {
    const fixture = await withTopic();
    const memoId = await post(fixture, "引用元");
    await seedDocument(fixture.userId, {
      id: "doc-trashed",
      topicId: fixture.topicId,
      status: "trashed",
    });
    await seedSourceLink(fixture.userId, "doc-trashed", memoId);

    const { sourceMemos } = await read(fixture, "doc-trashed");

    expect(sourceMemos.map((source) => source.memoId)).toEqual([memoId]);
  });

  // TC-listDocumentSourceMemos-009 / 010.
  it("refuses a document that is not there", async () => {
    const fixture = await withTopic();
    expect(
      isNotFoundError(await capture(() => read(fixture, "doc-gone"))),
    ).toBe(true);
  });

  it("refuses a document that belongs to somebody else", async () => {
    const stranger = await withTopic();
    const theirs = await writeDocument(stranger, []);
    const fixture = await withTopic();

    expect(isNotFoundError(await capture(() => read(fixture, theirs.id)))).toBe(
      true,
    );
  });

  // TC-listDocumentSourceMemos-011.
  it("refuses a blank id as a value violation", async () => {
    const fixture = await withTopic();

    const raised = await capture(() => read(fixture, ""));

    expect(isBusinessRuleError(raised)).toBe(true);
    if (!isBusinessRuleError(raised)) throw new Error("unreachable");
    expect(raised.code).toBe(KnowledgeErrorCode.InvalidDocumentId);
  });

  // TC-listDocumentSourceMemos-012.
  it("translates a storage failure into SystemError(DatabaseError)", async () => {
    const fixture = await withTopic();
    const memoId = await post(fixture, "引用元");
    const created = await writeDocument(fixture, [memoId]);
    await hideTable(fixture.userId, "memos");

    const raised = await capture(() => read(fixture, created.id));

    expect(isSystemError(raised)).toBe(true);
    if (!isSystemError(raised)) throw new Error("unreachable");
    expect(raised.code).toBe("DATABASE_ERROR");
  });
});
