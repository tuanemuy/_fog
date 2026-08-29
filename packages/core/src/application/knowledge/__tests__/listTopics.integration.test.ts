import { describe, expect, it } from "vitest";
import { isSystemError } from "../../errors";
import { createTopic } from "../createTopic";
import { listTopics } from "../listTopics";
import { updateTopic } from "../updateTopic";
import {
  capture,
  hideTable,
  seedDocument,
  trashTopic,
  withAccount,
} from "./helpers";

describe("listTopics", () => {
  // TC-listTopics-001.
  it("returns each topic with the active documents under it", async () => {
    const { container, userId } = await withAccount();
    const first = await createTopic({
      container,
      input: { userId, name: "あいう", description: "説明" },
    });
    const second = await createTopic({
      container,
      input: { userId, name: "かきく" },
    });
    await seedDocument(userId, {
      id: "doc-1",
      topicId: first.topic.id,
      title: "文書1",
    });
    await seedDocument(userId, {
      id: "doc-2",
      topicId: second.topic.id,
      title: "文書2",
    });

    const { topics } = await listTopics({
      container,
      input: { userId, includeArchived: false },
    });

    expect(
      topics.map((topic) => [
        topic.name,
        topic.description,
        topic.documents.map((document) => document.title),
      ]),
    ).toEqual([
      ["あいう", "説明", ["文書1"]],
      ["かきく", null, ["文書2"]],
    ]);
    expect(topics[0]?.documents[0]?.updatedAt).toBeInstanceOf(Date);
  });

  // TC-listTopics-002 / 003.
  it("includes the completed topics only when asked to", async () => {
    const { container, userId } = await withAccount();
    await createTopic({ container, input: { userId, name: "あいう" } });
    await createTopic({ container, input: { userId, name: "かきく" } });
    const done = await createTopic({
      container,
      input: { userId, name: "さしす" },
    });
    await updateTopic({
      container,
      input: { userId, topicId: done.topic.id, archived: true },
    });

    const included = await listTopics({
      container,
      input: { userId, includeArchived: true },
    });
    expect(included.topics.map((topic) => topic.name)).toEqual([
      "あいう",
      "かきく",
      "さしす",
    ]);
    expect(included.topics.map((topic) => topic.status)).toEqual([
      "active",
      "active",
      "archived",
    ]);

    const excluded = await listTopics({
      container,
      input: { userId, includeArchived: false },
    });
    expect(excluded.topics.map((topic) => topic.name)).toEqual([
      "あいう",
      "かきく",
    ]);
  });

  // TC-listTopics-004.
  it("never returns a topic in the trash", async () => {
    const { container, userId } = await withAccount();
    const kept = await createTopic({
      container,
      input: { userId, name: "あいう" },
    });
    const gone = await createTopic({
      container,
      input: { userId, name: "かきく" },
    });
    await trashTopic(userId, gone.topic.id);

    const { topics } = await listTopics({
      container,
      input: { userId, includeArchived: true },
    });

    expect(topics.map((topic) => topic.id)).toEqual([kept.topic.id]);
  });

  it("answers with an empty list when there is nothing (TC-listTopics-005)", async () => {
    const { container, userId } = await withAccount();

    const { topics } = await listTopics({
      container,
      input: { userId, includeArchived: true },
    });

    expect(topics).toEqual([]);
  });

  it("gives a topic that holds nothing an empty list (TC-listTopics-006)", async () => {
    const { container, userId } = await withAccount();
    await createTopic({ container, input: { userId, name: "あいう" } });

    const { topics } = await listTopics({
      container,
      input: { userId, includeArchived: true },
    });

    expect(topics[0]?.documents).toEqual([]);
  });

  // TC-listTopics-007.
  it("leaves out a document in the trash", async () => {
    const { container, userId } = await withAccount();
    const { topic } = await createTopic({
      container,
      input: { userId, name: "あいう" },
    });
    await seedDocument(userId, {
      id: "doc-1",
      topicId: topic.id,
      title: "生きている",
    });
    await seedDocument(userId, {
      id: "doc-2",
      topicId: topic.id,
      title: "捨てた",
      status: "trashed",
    });

    const { topics } = await listTopics({
      container,
      input: { userId, includeArchived: true },
    });

    expect(topics[0]?.documents.map((document) => document.title)).toEqual([
      "生きている",
    ]);
  });

  // TC-listTopics-009. The isolation is structural: the stranger's read
  // opens a different Durable Object, and there is no predicate to forget.
  it("shows nothing of another user's topics", async () => {
    const owner = await withAccount();
    const stranger = await withAccount();
    const { topic } = await createTopic({
      container: owner.container,
      input: { userId: owner.userId, name: "あいう" },
    });
    await seedDocument(owner.userId, { id: "doc-1", topicId: topic.id });

    const { topics } = await listTopics({
      container: stranger.container,
      input: { userId: stranger.userId, includeArchived: true },
    });

    expect(topics).toEqual([]);
  });

  // TC-listTopics-011.
  it("translates a storage failure into SystemError(DatabaseError)", async () => {
    const { container, userId } = await withAccount();
    await hideTable(userId, "topics");

    const raised = await capture(() =>
      listTopics({ container, input: { userId, includeArchived: true } }),
    );

    expect(isSystemError(raised)).toBe(true);
    if (!isSystemError(raised)) throw new Error("unreachable");
    expect(raised.code).toBe("DATABASE_ERROR");
  });
});
