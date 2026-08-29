import type { TopicWithDocumentsView } from "@repo/core/application/knowledge/view";
import { describe, expect, it } from "vitest";
import { timeLabel } from "@/components/timeline/format";
import {
  postedLabel,
  selectTopicsBody,
  splitTopics,
  updatedLabel,
} from "../format";

const AT = new Date("2026-07-20T03:30:00.000Z");

function topic(
  id: string,
  status: "active" | "archived",
): TopicWithDocumentsView {
  return {
    id,
    name: id,
    description: null,
    status,
    createdAt: AT,
    updatedAt: AT,
    documents: [],
  };
}

describe("updatedLabel / postedLabel", () => {
  // The zone is fixed at Asia/Tokyo rather than taken from the runtime:
  // these strings are produced on the server and again on hydration, and
  // Workers run in UTC while a reader does not. 03:30 UTC is the 20th in
  // Tokyo, and rendering it in UTC would say the same day here — so the
  // hour is what shows the shift.
  it("renders instants in the display zone, not the runtime's", () => {
    expect(updatedLabel(AT)).toBe("7月20日 更新");
    expect(postedLabel(AT)).toBe("7月20日 12:30 PM");
  });

  it("puts an instant late in the UTC day on the next Tokyo day", () => {
    expect(updatedLabel(new Date("2026-07-20T16:00:00.000Z"))).toBe(
      "7月21日 更新",
    );
  });

  // The two screens link into each other, so the same memo must carry the
  // same clock in both. This turns red if topics grows a clock of its own.
  it.each([
    ["2026-07-20T03:30:00.000Z"],
    ["2026-07-20T15:00:00.000Z"],
    ["2026-07-20T16:00:00.000Z"],
  ])("reads the clock exactly as the timeline does (%s)", (iso) => {
    const at = new Date(iso);
    const [, ...clock] = postedLabel(at).split(" ");
    expect(clock.join(" ")).toBe(timeLabel(at));
  });
});

describe("splitTopics", () => {
  it("divides the one read into the two sections the screen draws", () => {
    const sections = splitTopics([
      topic("a", "active"),
      topic("b", "archived"),
      topic("c", "active"),
    ]);

    expect(sections.active.map((item) => item.id)).toEqual(["a", "c"]);
    expect(sections.archived.map((item) => item.id)).toEqual(["b"]);
  });

  it("only partitions — the order inside each section is the server's", () => {
    const sections = splitTopics([topic("z", "active"), topic("a", "active")]);

    expect(sections.active.map((item) => item.id)).toEqual(["z", "a"]);
  });

  it("answers with two empty sections for an empty list", () => {
    expect(splitTopics([])).toEqual({ active: [], archived: [] });
  });
});

describe("selectTopicsBody", () => {
  it("is empty only when there is nothing at all", () => {
    expect(selectTopicsBody({ active: [], archived: [] })).toBe("empty");
  });

  // A reader whose topics are all completed has a list, folded — telling
  // them to write their first topic would be false.
  it("is a list when everything is completed", () => {
    expect(
      selectTopicsBody({ active: [], archived: [topic("a", "archived")] }),
    ).toBe("list");
  });

  it("is a list when anything is in progress", () => {
    expect(
      selectTopicsBody({ active: [topic("a", "active")], archived: [] }),
    ).toBe("list");
  });
});
