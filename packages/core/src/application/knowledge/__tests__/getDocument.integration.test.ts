import { isBusinessRuleError } from "@repo/core/domain/error";
import { Actor, UserId } from "@repo/core/domain/identity/valueObject";
import { KnowledgeErrorCode } from "@repo/core/domain/knowledge/errorCode";
import { describe, expect, it } from "vitest";
import { isNotFoundError, isSystemError } from "../../errors";
import { postMemo } from "../../memo/postMemo";
import { createDocument } from "../createDocument";
import { createTopic } from "../createTopic";
import { getDocument } from "../getDocument";
import { capture, hideTable, seedDocument, withAccount } from "./helpers";

const BODY = "トップは制作の姿勢を見せる";

async function withTopic() {
  const { container, userId } = await withAccount();
  const topic = await createTopic({
    container,
    input: { userId, name: "ブランド刷新" },
  });
  return { container, userId, topicId: topic.id };
}

async function writeDocument(
  fixture: Awaited<ReturnType<typeof withTopic>>,
  fields: Partial<{
    title: string;
    body: string;
    sourceMemoIds: string[];
  }> = {},
) {
  return createDocument({
    container: fixture.container,
    input: {
      userId: fixture.userId,
      actor: Actor.user(UserId.create(fixture.userId)),
      topicId: fixture.topicId,
      title: fields.title ?? "サイト構成の方針",
      body: fields.body ?? BODY,
      sourceMemoIds: fields.sourceMemoIds ?? [],
    },
  });
}

describe("getDocument", () => {
  // TC-getDocument-001.
  it("returns the document with the version an editor opens on", async () => {
    const fixture = await withTopic();
    const created = await writeDocument(fixture);

    const document = await getDocument({
      container: fixture.container,
      input: { userId: fixture.userId, documentId: created.id },
    });

    expect(document).toEqual({
      id: created.id,
      topicId: fixture.topicId,
      title: "サイト構成の方針",
      body: BODY,
      latestRevision: 1,
      version: 0,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
    });
  });

  // TC-getDocument-002. A document that has been created and not yet
  // written is a legitimate state.
  it("returns an empty body as an empty body", async () => {
    const fixture = await withTopic();
    const created = await writeDocument(fixture, { body: "" });

    const document = await getDocument({
      container: fixture.container,
      input: { userId: fixture.userId, documentId: created.id },
    });

    expect(document.body).toBe("");
  });

  // TC-getDocument-003. The sources are `listDocumentSourceMemos`'s, and
  // keeping them out is what lets this entry be published to the AI
  // surface: that read sees the trash and this one must not.
  it("carries no source memos even when the document has some", async () => {
    const fixture = await withTopic();
    const { memo } = await postMemo({
      container: fixture.container,
      input: {
        body: "引用元",
        actor: Actor.user(UserId.create(fixture.userId)),
      },
    });
    const created = await writeDocument(fixture, { sourceMemoIds: [memo.id] });

    const document = await getDocument({
      container: fixture.container,
      input: { userId: fixture.userId, documentId: created.id },
    });

    expect(Object.keys(document).sort()).toEqual([
      "body",
      "createdAt",
      "id",
      "latestRevision",
      "title",
      "topicId",
      "updatedAt",
      "version",
    ]);
  });

  // TC-getDocument-004 / 005 / 006. The three answer alike on purpose: a
  // caller must not be able to tell "not there" from "in the trash" from
  // "somebody else's".
  it("refuses a document that is not there", async () => {
    const fixture = await withTopic();

    const raised = await capture(() =>
      getDocument({
        container: fixture.container,
        input: { userId: fixture.userId, documentId: "doc-gone" },
      }),
    );

    expect(isNotFoundError(raised)).toBe(true);
  });

  it("refuses a document that is in the trash", async () => {
    const fixture = await withTopic();
    await seedDocument(fixture.userId, {
      id: "doc-trashed",
      topicId: fixture.topicId,
      status: "trashed",
    });

    const raised = await capture(() =>
      getDocument({
        container: fixture.container,
        input: { userId: fixture.userId, documentId: "doc-trashed" },
      }),
    );

    expect(isNotFoundError(raised)).toBe(true);
  });

  it("refuses a document that belongs to somebody else", async () => {
    const stranger = await withTopic();
    const theirs = await writeDocument(stranger);
    const fixture = await withTopic();

    const raised = await capture(() =>
      getDocument({
        container: fixture.container,
        input: { userId: fixture.userId, documentId: theirs.id },
      }),
    );

    expect(isNotFoundError(raised)).toBe(true);
  });

  // TC-getDocument-007. A blank id is a broken value and not a missing
  // row, so the two failures stay different kinds.
  it("refuses a blank id as a value violation", async () => {
    const fixture = await withTopic();

    const raised = await capture(() =>
      getDocument({
        container: fixture.container,
        input: { userId: fixture.userId, documentId: "" },
      }),
    );

    expect(isBusinessRuleError(raised)).toBe(true);
    if (!isBusinessRuleError(raised)) throw new Error("unreachable");
    expect(raised.code).toBe(KnowledgeErrorCode.InvalidDocumentId);
  });

  // TC-getDocument-009.
  it("translates a storage failure into SystemError(DatabaseError)", async () => {
    const fixture = await withTopic();
    const created = await writeDocument(fixture);
    await hideTable(fixture.userId, "documents");

    const raised = await capture(() =>
      getDocument({
        container: fixture.container,
        input: { userId: fixture.userId, documentId: created.id },
      }),
    );

    expect(isSystemError(raised)).toBe(true);
    if (!isSystemError(raised)) throw new Error("unreachable");
    expect(raised.code).toBe("DATABASE_ERROR");
  });
});
