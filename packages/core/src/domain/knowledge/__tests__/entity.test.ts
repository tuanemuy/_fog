import { describe, expect, it } from "vitest";
import { UserId } from "../../identity/valueObject";
import type { ArchivedTopic } from "../entity";
import { Topic } from "../entity";

const USER = UserId.create("user-1");
const CREATED = new Date("2026-08-01T00:00:00.000Z");
const LATER = new Date("2026-08-02T09:00:00.000Z");

function activeTopic(description: string | null = "本の要約置き場") {
  return Topic.create(
    { id: "topic-1", userId: USER, name: "読書メモ", description },
    CREATED,
  );
}

function archivedTopic(): ArchivedTopic {
  return Topic.archive(activeTopic(), LATER);
}

describe("Topic.create", () => {
  it("starts active at version 0 with both timestamps at `now`", () => {
    const topic = activeTopic();
    expect(topic.status).toBe("active");
    expect(topic.version).toBe(0);
    expect(topic.name).toBe("読書メモ");
    expect(topic.description).toBe("本の要約置き場");
    expect(topic.createdAt).toBe(CREATED);
    expect(topic.updatedAt).toBe(CREATED);
  });

  it("keeps a null description as null (TC-createTopic-002)", () => {
    expect(activeTopic(null).description).toBeNull();
  });
});

describe("Topic.rename", () => {
  it("advances the version and `updatedAt`, leaving `createdAt` alone", () => {
    const renamed = Topic.rename(activeTopic(), "新しい名前", LATER);
    expect(renamed.name).toBe("新しい名前");
    expect(renamed.version).toBe(1);
    expect(renamed.updatedAt).toBe(LATER);
    expect(renamed.createdAt).toBe(CREATED);
  });

  // TC-updateTopic-010. An archived topic is a `LiveTopic`, and the
  // signature carries `T` through so the status survives the rename.
  it("keeps an archived topic archived", () => {
    const renamed = Topic.rename(archivedTopic(), "新しい名前", LATER);
    expect(renamed.status).toBe("archived");
    expect(renamed.name).toBe("新しい名前");
  });
});

describe("Topic.changeDescription", () => {
  it("replaces the description and advances the version", () => {
    const changed = Topic.changeDescription(activeTopic(), "新しい説明", LATER);
    expect(changed.description).toBe("新しい説明");
    expect(changed.version).toBe(1);
    expect(changed.updatedAt).toBe(LATER);
  });

  // TC-updateTopic-003. `null` is an instruction, not an absence.
  it("removes the description when handed null", () => {
    const changed = Topic.changeDescription(activeTopic(), null, LATER);
    expect(changed.description).toBeNull();
    expect(changed.version).toBe(1);
  });

  it("keeps an archived topic archived", () => {
    expect(
      Topic.changeDescription(archivedTopic(), "新しい説明", LATER).status,
    ).toBe("archived");
  });
});

describe("Topic.archive / unarchive", () => {
  it("moves to archived and advances the version (TC-updateTopic-004)", () => {
    const archived = Topic.archive(activeTopic(), LATER);
    expect(archived.status).toBe("archived");
    expect(archived.version).toBe(1);
    expect(archived.updatedAt).toBe(LATER);
  });

  it("moves back to active (TC-updateTopic-005)", () => {
    const reopened = Topic.unarchive(archivedTopic(), LATER);
    expect(reopened.status).toBe("active");
  });

  // TC-updateTopic-006: the round trip lands back on `active` and the
  // version has advanced twice, not been reset.
  it("advances the version once per step of a round trip", () => {
    const reopened = Topic.unarchive(
      Topic.archive(activeTopic(), LATER),
      LATER,
    );
    expect(reopened.status).toBe("active");
    expect(reopened.version).toBe(2);
  });
});

describe("Topic.touch", () => {
  // TC-updateTopic-007 / 008: asking for the state the topic is already in
  // changes nothing about it, and still advances the version — the write
  // took part in the OCC sequence whether or not it altered anything.
  it("advances the version and `updatedAt` with nothing else changed", () => {
    const topic = activeTopic();
    const touched = Topic.touch(topic, LATER);
    expect(touched.version).toBe(1);
    expect(touched.updatedAt).toBe(LATER);
    expect(touched.name).toBe(topic.name);
    expect(touched.description).toBe(topic.description);
    expect(touched.status).toBe("active");
  });

  it("keeps an archived topic archived", () => {
    expect(Topic.touch(archivedTopic(), LATER).status).toBe("archived");
  });
});

describe("Topic.reconstruct", () => {
  const row = {
    id: "topic-1",
    userId: "user-1",
    name: "読書メモ",
    description: "本の要約置き場",
    version: 3,
    createdAt: CREATED,
    updatedAt: LATER,
    trashedAt: null,
    purgeAfter: null,
    wasArchived: null,
  };

  it.each(["active", "archived"] as const)("rebuilds a %s topic", (status) => {
    const topic = Topic.reconstruct({ ...row, status });
    expect(topic.status).toBe(status);
    expect(topic.version).toBe(3);
    expect(topic.name).toBe("読書メモ");
  });

  it("rebuilds a trashed topic with its trash columns", () => {
    const trashedAt = new Date("2026-08-03T00:00:00.000Z");
    const purgeAfter = new Date("2026-09-02T00:00:00.000Z");
    const topic = Topic.reconstruct({
      ...row,
      status: "trashed",
      trashedAt,
      purgeAfter,
      wasArchived: true,
    });
    expect(topic.status).toBe("trashed");
    if (topic.status !== "trashed") throw new Error("unreachable");
    expect(topic.trashedAt).toBe(trashedAt);
    expect(topic.purgeAfter).toBe(purgeAfter);
    expect(topic.wasArchived).toBe(true);
  });

  it.each([
    ["an unknown status", { ...row, status: "nonsense" }],
    [
      "a live row carrying trash columns",
      { ...row, status: "active", trashedAt: CREATED },
    ],
    ["a trashed row missing them", { ...row, status: "trashed" }],
  ])("refuses %s", (_label, input) => {
    expect(() => Topic.reconstruct(input)).toThrow();
  });
});
