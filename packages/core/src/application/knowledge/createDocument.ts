import type { Actor } from "@repo/core/domain/identity/valueObject";
import type { ServiceArgs } from "../types";
import type { ActorRpcInput } from "./rpc";
import { type CreatedDocumentView, toCreatedDocumentView } from "./view";

/**
 * What a revision records when the person writing it said nothing.
 *
 * `spec/domains/knowledge.md#ChangeReason` puts the default here rather
 * than in the value object on purpose: the domain always demands a
 * non-empty reason, so `editDocumentByAi` — the one entry where a reason
 * is mandatory — can refuse a blank one instead of being handed this.
 */
const DEFAULT_CHANGE_REASON = "作成";

export type CreateDocumentInput = {
  userId: string;
  /**
   * **`Actor`, not `UserActor`.** `create_document` is published to the AI
   * surface as well (`spec/usecases/knowledge.md`), so the revision this
   * writes has to be able to record either kind of author — narrowing it
   * would make the two entries differ in what they can record.
   */
  actor: Actor;
  topicId: string;
  title: string;
  body: string;
  /** Empty is a document written from nothing, which is legitimate. */
  sourceMemoIds: readonly string[];
  /** Omitted or blank means {@link DEFAULT_CHANGE_REASON}. */
  changeReason?: string;
};

export type CreateDocumentOutput = CreatedDocumentView;

function toActorRpcInput(actor: Actor): ActorRpcInput {
  return actor.kind === "user"
    ? { kind: "user" }
    : {
        kind: "aiClient",
        connectionId: actor.connectionId,
        clientName: actor.clientName,
      };
}

/**
 * Creates a document with its first revision and its source links
 * (S-DT-04, S-AI-03).
 *
 * Both ids are minted here, from the container's `IdGenerator`, because
 * the Durable Object must not carry an ambient generator; the timestamps
 * are read on the far side, from the object's own clock, in the same
 * transaction as the writes they date.
 *
 * **The only thing decided on this side is the change reason.** Blank
 * means「作成」— a revision with no "why" is not a thing the domain has —
 * and the substitution happens whoever asked, human UI and AI client
 * alike (`spec/usecases/knowledge.md#createDocument`). Keeping it in the
 * application layer rather than in `ChangeReason` is what leaves
 * `editDocumentByAi` free to demand a reason. Everything
 * else is checked once, on the far side: the topic and every cited memo
 * have to exist and be out of the trash, and a single failure fails the
 * whole thing rather than leaving a document half-cited.
 *
 * **Nothing is emitted.** The knowledge domain defines no event type —
 * the revision table already holds the business history, and the search
 * index is written inside the same transaction as the rows it describes.
 */
export async function createDocument({
  container,
  input,
}: ServiceArgs<CreateDocumentInput>): Promise<CreateDocumentOutput> {
  const reason = input.changeReason ?? "";
  const created = await container.knowledgeGateway.createDocument({
    documentId: container.idGenerator.next(),
    revisionId: container.idGenerator.next(),
    userId: input.userId,
    topicId: input.topicId,
    title: input.title,
    body: input.body,
    sourceMemoIds: input.sourceMemoIds,
    changeReason: reason.trim().length === 0 ? DEFAULT_CHANGE_REASON : reason,
    actor: toActorRpcInput(input.actor),
  });
  return toCreatedDocumentView(created);
}
