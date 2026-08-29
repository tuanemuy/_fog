import { z } from "zod";

/**
 * Transport-boundary schemas for the topic screens — shape and DoS only.
 *
 * The meaningful rules about a name (trimmed non-empty, no line break, at
 * most 100 code points) belong to `TopicName` and must surface as a
 * `BusinessRuleError`; restating them here would report a 101-character
 * name as a transport failure and give the same input two different answers
 * the moment the two copies drifted. The ceilings below only keep a
 * multi-megabyte payload away from the Durable Object.
 *
 * They are set past twice the domain's bound because `.max()` counts UTF-16
 * code units, where one non-BMP code point costs two: only a ceiling above
 * that lets an over-long emoji name reach `TopicName` and fail there as a
 * `BusinessRuleError`.
 */
export const TOPIC_NAME_MAX_LENGTH = 400;

export const TOPIC_DESCRIPTION_MAX_LENGTH = 2_000;

/**
 * The `topicId` ceiling, shared with every boundary that carries one.
 *
 * The same id travels in the detail route's params and in each mutation's
 * payload, and each of those is a separate transport boundary that decides
 * on its own whether to let the value through. A boundary reading a smaller
 * number would refuse an id the others just accepted.
 */
export const TOPIC_ID_MAX_LENGTH = 128;

const topicIdField = z.string().min(1).max(TOPIC_ID_MAX_LENGTH);

const nameField = z
  .string({ message: "トピック名を入力してください" })
  .min(1, { message: "トピック名を入力してください" })
  .max(TOPIC_NAME_MAX_LENGTH, { message: "トピック名が長すぎます" });

const descriptionField = z
  .string()
  .max(TOPIC_DESCRIPTION_MAX_LENGTH, { message: "説明文が長すぎます" });

/**
 * Creating a topic.
 *
 * `description` is nullable rather than optional: the form always says
 * something about it, and "no description" is `null` all the way down —
 * the empty string is not a value `TopicDescription` has.
 */
export const createTopicSchema = z.object({
  name: nameField,
  description: descriptionField.nullable(),
});

/**
 * Renaming and re-describing, as one save.
 *
 * The two travel together because the detail screen edits them in one
 * form: sending only what changed would make an empty save — the reader
 * pressing 保存 without typing — a request with no fields at all.
 */
export const editTopicSchema = z.object({
  topicId: topicIdField,
  name: nameField,
  description: descriptionField.nullable(),
});

export const setTopicArchivedSchema = z.object({
  topicId: topicIdField,
  archived: z.boolean(),
});

export const topicDetailSchema = z.object({ topicId: topicIdField });

/**
 * Whether an id from the URL can produce a screen at all.
 *
 * Deliberately **stricter than `topicDetailSchema`**, in one direction
 * only: a whitespace-only id passes `.min(1)` (the schema does not trim, so
 * that a blank id fails as the domain's `BusinessRuleError` rather than as
 * a transport failure) and would then die on `TopicId.create` inside the
 * Durable Object, past the read's `isNotFoundError` catch — so it is
 * trimmed here instead, to settle it as the「見つからない」state
 * `spec/pages/index.md#P-07` defines. Everything this accepts, the schema
 * accepts.
 */
export function isDisplayableTopicId(raw: string): boolean {
  return raw.trim().length > 0 && raw.length <= TOPIC_ID_MAX_LENGTH;
}

/**
 * What the form means by "no description".
 *
 * Blank and absent are the same thing: the domain has no empty
 * description, so a field the reader left alone must travel as `null`
 * rather than as `""`, which `TopicDescription.create` would refuse.
 */
export function toDescription(raw: string): string | null {
  const trimmed = raw.trim();
  return trimmed.length === 0 ? null : trimmed;
}
