import {
  Actor,
  AiClientConnectionId,
  ClientName,
  UserId,
} from "@repo/core/domain/identity/valueObject";
import { describe, expect, it } from "vitest";
import type { CreateDocumentInput } from "../createDocument";
import type { CreateTopicInput } from "../createTopic";
import type { GetDocumentInput } from "../getDocument";
import type { GetTopicInput } from "../getTopic";
import type { GetTopicNameInput } from "../getTopicName";
import type { ListDocumentSourceMemosInput } from "../listDocumentSourceMemos";
import type { ListDocumentsReferencingMemoInput } from "../listDocumentsReferencingMemo";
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

  it("gives the human-only reads none either — the exclusion is the wiring", () => {
    const noActor = <T>(_input: "actor" extends keyof T ? never : T) => true;
    expect(noActor<GetTopicInput>({ userId: "u", topicId: "t" })).toBe(true);
    // `getTopicName` is human-only for a different reason than `getTopic`:
    // nothing it answers is withheld from an AI caller — `list_topics`
    // already carries every topic's name — so what the star marks is the
    // count of published verbs. The exclusion is still the wiring, and
    // this line holds only that there is no actor to branch on.
    expect(noActor<GetTopicNameInput>({ userId: "u", topicId: "t" })).toBe(
      true,
    );
    // `getDocument` is published to both and still has no actor: nothing
    // in reading a document could branch on who asked (TC-getDocument-008).
    // **Limit: this is the type alone.** No AI-facing presentation wires
    // `getDocument` yet, so "an AI caller gets the same result" has no run
    // to assert on here; what is held is that the input carries nothing to
    // branch on.
    expect(noActor<GetDocumentInput>({ userId: "u", documentId: "d" })).toBe(
      true,
    );
    expect(
      noActor<ListDocumentSourceMemosInput>({ userId: "u", documentId: "d" }),
    ).toBe(true);
    expect(
      noActor<ListDocumentsReferencingMemoInput>({ userId: "u", memoId: "m" }),
    ).toBe(true);
  });

  /**
   * **`createDocument` is the one entry here that takes an `actor`, and it
   * takes the whole union.** It is published to both surfaces, so the
   * revision it writes has to be able to name a person *or* a client; the
   * human-only editing entries narrow theirs to `UserActor` instead, and
   * that narrowing is what makes an AI client editing through them a type
   * error rather than a check somebody could forget.
   *
   * Narrowing this one would turn the file red, which is the only thing
   * that would notice.
   */
  it("lets the shared write name either kind of author", () => {
    const userId = UserId.create("user-1");
    const accepts = (_input: CreateDocumentInput) => true;
    const base = {
      userId: "user-1",
      topicId: "t",
      title: "題",
      body: "",
      sourceMemoIds: [],
    };
    expect(accepts({ ...base, actor: Actor.user(userId) })).toBe(true);
    expect(
      accepts({
        ...base,
        actor: Actor.aiClient(
          userId,
          AiClientConnectionId.create("conn-1"),
          ClientName.create("Claude"),
        ),
      }),
    ).toBe(true);
  });
});
