import { describe, expect, it } from "vitest";
import type { CreateTopicInput } from "../createTopic";
import type { GetTopicInput } from "../getTopic";
import type { ListTopicsInput } from "../listTopics";
import type { UpdateTopicInput } from "../updateTopic";

/**
 * What keeps the AI surface and the human screens on the same behaviour —
 * and what keeps one entry off the AI surface entirely
 * (`spec/usecases/knowledge.md`「共通事項」).
 *
 * **`createTopic` / `updateTopic` / `listTopics` are published to both, and
 * behave identically because there is nothing to behave differently on.**
 * None of them takes an `actor`, so no branch on who asked is expressible;
 * TC-createTopic-013, TC-updateTopic-021 and TC-listTopics-010 ask for
 * exactly that and are satisfied by the type rather than by a run. Adding
 * an `actor` to any of the three turns this file red, which is the only
 * thing that would notice.
 *
 * **`getTopic` is human-only, and that is not a runtime property either.**
 * It takes no `actor` to narrow, so what excludes it is that no AI-facing
 * presentation wires it — and there is no AI surface in the repository yet,
 * so there is nothing to assert against and none is invented here. What
 * holds that row is that the roster of callers is reviewable and empty on
 * the AI side.
 */
describe("the knowledge usecases' public surface", () => {
  it("gives the three shared entries no actor to branch on", () => {
    const noActor = <T>(_input: "actor" extends keyof T ? never : T) => true;
    expect(noActor<CreateTopicInput>({ userId: "u", name: "n" })).toBe(true);
    expect(noActor<UpdateTopicInput>({ userId: "u", topicId: "t" })).toBe(true);
    expect(
      noActor<ListTopicsInput>({ userId: "u", includeArchived: true }),
    ).toBe(true);
  });

  it("gives the human-only read none either — the exclusion is the wiring", () => {
    const noActor = <T>(_input: "actor" extends keyof T ? never : T) => true;
    expect(noActor<GetTopicInput>({ userId: "u", topicId: "t" })).toBe(true);
  });
});
