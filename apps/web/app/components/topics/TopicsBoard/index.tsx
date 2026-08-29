"use client";

import type { TopicWithDocumentsView } from "@repo/core/application/knowledge/view";
import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  useActionState,
  useEffect,
  useId,
  useMemo,
  useOptimistic,
  useRef,
  useState,
} from "react";
import { selectTopicsBody, splitTopics } from "@/components/topics/format";
import {
  TOPIC_DESCRIPTION_MAX_LENGTH,
  TOPIC_NAME_MAX_LENGTH,
  toDescription,
} from "@/components/topics/schema";
import { FormMessage } from "@/components/ui/FormMessage";
import { displayError } from "@/presentation/errorDisplay";
import {
  extractSerializedError,
  type SerializedError,
} from "@/presentation/errorResponse";
import { createTopicFn } from "./action";

/** Marks the topic a submit is still waiting on. Never persisted. */
const PENDING_ID_PREFIX = "pending:";

const NO_PENDING: readonly TopicWithDocumentsView[] = [];

const PILL_INPUT =
  "min-w-0 flex-1 rounded-full [border:var(--border-input)] bg-bg-card px-5 py-2.5 text-base text-neutral-900 transition-colors placeholder:text-neutral-400 focus-visible:border-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus aria-[invalid=true]:border-error";

const ADD_BUTTON =
  "flex-none cursor-pointer rounded-full bg-primary-dark p-(--pad-btn-sm) text-sm font-medium text-text-inverse transition-colors enabled:hover:bg-primary-darker disabled:cursor-default disabled:bg-neutral-200 disabled:text-neutral-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

const SECTION_TOGGLE =
  "mt-section flex w-full cursor-pointer items-center gap-sm border-t border-neutral-100 pt-lg pb-3 text-xs font-semibold tracking-label text-neutral-600 transition-colors hover:text-neutral-900 focus-visible:rounded-md focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

const ROW =
  "flex items-center gap-md rounded-md py-row no-underline transition-colors hover:bg-neutral-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 10 10"
      fill="none"
      className={`size-2.5 flex-none transition-transform ${
        open ? "rotate-90" : ""
      }`}
    >
      <path
        d="M3.5 2L7 5L3.5 8"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type FormState = { error: SerializedError | null };
const NO_ERROR: FormState = { error: null };

function pendingTopic(
  name: string,
  description: string | null,
  at: Date,
): TopicWithDocumentsView {
  return {
    id: `${PENDING_ID_PREFIX}${at.getTime()}`,
    name,
    description,
    status: "active",
    createdAt: at,
    updatedAt: at,
    documents: [],
  };
}

/**
 * The topic list, from the moment the server hands it over (P-06).
 *
 * **This island owns the list**, and it owns it because the one mutation on
 * this screen changes its membership: creating a topic adds a row, which no
 * item-local optimistic state can express — it is the parent's. The form
 * sits in here for the same reason, and dispatches the submit from its own
 * action while the optimistic append happens beside the list.
 *
 * Whether the completed section is open is client state and deliberately
 * not in the URL: `spec/pages/index.md#P-06` asks only that it can be
 * folded, and putting it in the URL would add a field to the transport
 * boundary for something a reload has no obligation to remember.
 *
 * **Limit: an optimistic row is appended, not sorted into place.** The
 * server orders by name under SQLite's collation, which this side cannot
 * reproduce, so the row lands at the end of the section and moves to its
 * real position when `router.invalidate()` brings the list back.
 */
export function TopicsBoard({
  seed,
}: {
  seed: readonly TopicWithDocumentsView[];
}) {
  const router = useRouter();
  const createTopic = useServerFn(createTopicFn);
  const nameFieldId = useId();
  const errorId = useId();
  const archivedListId = useId();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [emptyNameRejected, setEmptyNameRejected] = useState(false);
  const [archivedOpen, setArchivedOpen] = useState(false);

  // Topics whose own read has not landed yet. They are held here rather
  // than only in `useOptimistic` because the loader forwards the RSC
  // promise unresolved: `router.invalidate()` resolves a round trip before
  // the seed carrying the new topic arrives, and an optimistic row that
  // ended with the action would blink out in between.
  const [created, setCreated] = useState(NO_PENDING);
  const [fromServer, setFromServer] = useState(seed);
  if (fromServer !== seed) {
    setFromServer(seed);
    setCreated(NO_PENDING);
  }

  const base = useMemo(
    () => (created.length === 0 ? seed : [...seed, ...created]),
    [seed, created],
  );

  const [topics, addPending] = useOptimistic(
    base,
    (
      current: readonly TopicWithDocumentsView[],
      pending: TopicWithDocumentsView,
    ) =>
      current.some((topic) => topic.id === pending.id)
        ? current
        : [...current, pending],
  );

  const sections = useMemo(() => splitTopics(topics), [topics]);
  const body = selectTopicsBody(sections);

  // Derived rather than stored, so there is no slot that could still say
  // "empty" about a field that has since been typed into.
  const emptyName = emptyNameRejected && name.trim().length === 0;

  const formMessageRef = useRef<HTMLParagraphElement>(null);

  const [formState, submit, creating] = useActionState<FormState>(async () => {
    const typed = name;
    // The empty case never reaches the server: a topic with no name is not
    // a thing the domain has, and asking it to say so costs a round trip.
    if (typed.trim().length === 0) {
      setEmptyNameRejected(true);
      return NO_ERROR;
    }
    const note = toDescription(description);
    setName("");
    setDescription("");
    setEmptyNameRejected(false);
    const pending = pendingTopic(typed.trim(), note, new Date());
    setCreated((current) => [...current, pending]);
    addPending(pending);
    try {
      await createTopic({ data: { name: typed, description: note } });
      await router.invalidate();
      return NO_ERROR;
    } catch (error) {
      // What was typed comes back, because the retry is the same topic.
      setName(typed);
      setDescription(note ?? "");
      setCreated((current) =>
        current.filter((topic) => topic.id !== pending.id),
      );
      return { error: extractSerializedError(error) };
    }
  }, NO_ERROR);

  // The submit button is disabled while the create is in flight, so a
  // failure drops focus to `<body>`; the banner takes it, as in LoginForm.
  useEffect(() => {
    if (formState.error !== null) formMessageRef.current?.focus();
  }, [formState]);

  return (
    <section aria-label="トピック">
      <form
        action={submit}
        aria-busy={creating}
        className="flex flex-col gap-sm"
      >
        <div className="flex gap-sm">
          <input
            id={nameFieldId}
            type="text"
            name="name"
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            placeholder="新しいトピック"
            aria-label="新しいトピックの名前"
            aria-invalid={emptyName}
            aria-describedby={emptyName ? errorId : undefined}
            maxLength={TOPIC_NAME_MAX_LENGTH}
            className={PILL_INPUT}
          />
          <button type="submit" disabled={creating} className={ADD_BUTTON}>
            {creating ? "追加中…" : "追加"}
          </button>
        </div>
        <input
          type="text"
          name="description"
          value={description}
          onChange={(event) => setDescription(event.currentTarget.value)}
          placeholder="説明（任意）"
          aria-label="新しいトピックの説明（任意）"
          maxLength={TOPIC_DESCRIPTION_MAX_LENGTH}
          className={PILL_INPUT}
        />
        {/* Announced but never focused, unlike the banner below: the reader
            is typing in the box right above it, and that box is the one
            place this message points at. */}
        {emptyName ? (
          <p id={errorId} role="alert" className="text-sm text-error">
            トピック名を入力してください
          </p>
        ) : null}
        {formState.error !== null ? (
          <FormMessage ref={formMessageRef}>
            {displayError(formState.error)}
          </FormMessage>
        ) : null}
      </form>

      {body === "empty" ? (
        <div className="py-2xl text-center">
          <p className="text-base text-neutral-600">まだトピックがありません</p>
          <p className="mt-sm text-sm text-neutral-500">
            上の入力欄から最初のトピックを作ってみましょう。
          </p>
        </div>
      ) : (
        <div className="mt-lg">
          {sections.active.map((topic) => (
            <TopicRow key={topic.id} topic={topic} />
          ))}
        </div>
      )}

      {sections.archived.length > 0 ? (
        <>
          <button
            type="button"
            onClick={() => setArchivedOpen((open) => !open)}
            aria-expanded={archivedOpen}
            aria-controls={archivedListId}
            className={SECTION_TOGGLE}
          >
            <ChevronIcon open={archivedOpen} />
            完了済み（{sections.archived.length}）
          </button>
          <div id={archivedListId} hidden={!archivedOpen}>
            {sections.archived.map((topic) => (
              <TopicRow key={topic.id} topic={topic} archived />
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}

/**
 * One topic in the list.
 *
 * The whole row is the link into the detail screen — there is no second
 * control beside it, because deleting a topic belongs to another slice and
 * an inert menu would be worse than none.
 *
 * A completed topic reads quieter and drops its description: the section is
 * folded shut most of the time, and what it is for is finding a topic by
 * name.
 */
function TopicRow({
  topic,
  archived = false,
}: {
  topic: TopicWithDocumentsView;
  archived?: boolean;
}) {
  const pending = topic.id.startsWith(PENDING_ID_PREFIX);
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span
          className={`flex items-center gap-sm text-base ${
            archived
              ? "font-regular text-neutral-600"
              : "font-medium text-neutral-900"
          }`}
        >
          {topic.name}
          {/* A bare number reads as「読書メモ 0」, and a topic with nothing
              under it has no count worth announcing. The unit is `sr-only`
              rather than an `aria-label`, which a generic span does not
              expose. */}
          {topic.documents.length > 0 ? (
            <span className="text-xs font-medium text-neutral-400">
              {topic.documents.length}
              <span className="sr-only">件のドキュメント</span>
            </span>
          ) : null}
        </span>
        {!archived && topic.description !== null ? (
          <span className="mt-1.5 block text-sm leading-normal text-neutral-600">
            {topic.description}
          </span>
        ) : null}
      </span>
      {pending ? (
        <span className="flex-none text-xs text-neutral-400">作成中…</span>
      ) : null}
    </>
  );

  // A topic the server has not acknowledged has no id to navigate to.
  if (pending) {
    return (
      <div
        className={`${ROW} border-t border-neutral-100 opacity-60 first:border-t-0`}
      >
        {body}
      </div>
    );
  }
  return (
    <Link
      to="/topics/$topicId"
      params={{ topicId: topic.id }}
      className={`${ROW} border-t border-neutral-100 first:border-t-0`}
    >
      {body}
    </Link>
  );
}
