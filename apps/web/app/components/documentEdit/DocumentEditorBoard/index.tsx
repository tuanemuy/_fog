"use client";

import { snippetOf } from "@repo/core/lib/text";
import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  type KeyboardEvent,
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
} from "react";
import { sourcePostedLabel } from "@/components/document/format";
import {
  DOCUMENT_BODY_MAX_LENGTH,
  DOCUMENT_TITLE_MAX_LENGTH,
  SOURCE_MEMO_IDS_MAX,
  SOURCE_MEMO_SEARCH_LIMIT,
} from "@/components/document/schema";
import { KEYWORD_MAX_LENGTH } from "@/components/timeline/schema";
import { FormMessage } from "@/components/ui/FormMessage";
import { displayError } from "@/presentation/errorDisplay";
import {
  extractSerializedError,
  type SerializedError,
} from "@/presentation/errorResponse";
import { createDocumentFn, searchSourceMemosFn } from "./action";

const FIELD =
  "w-full rounded-md bg-bg-input p-(--pad-input) text-base text-neutral-900 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

// The title and the body carry no box of their own: the design puts reading
// and writing on the same surface, and a filled input would draw a seam the
// document does not have once it is saved.
const EDITOR_FIELD =
  "w-full border-none bg-transparent p-0 text-neutral-900 outline-none placeholder:text-neutral-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

const SAVE_BUTTON =
  "flex-none cursor-pointer rounded-full bg-primary-dark p-(--pad-btn-sm) text-sm font-medium text-text-inverse transition-colors enabled:hover:bg-primary-darker disabled:cursor-default disabled:bg-neutral-200 disabled:text-neutral-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

const PILL_BUTTON =
  "inline-flex cursor-pointer items-center gap-1.5 rounded-full [border:var(--border-input)] px-md py-2 text-sm font-medium text-primary-dark transition-colors not-aria-disabled:enabled:hover:text-primary-darker disabled:cursor-default disabled:text-neutral-400 aria-disabled:cursor-default aria-disabled:text-neutral-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

const ROW_ACTION =
  "inline-flex size-7 flex-none cursor-pointer items-center justify-center rounded-md text-neutral-500 transition-colors hover:text-neutral-900 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

const ROW = "relative flex items-center gap-3 py-row";

function PlusIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className="size-icon-xs flex-none"
    >
      <path
        d="M10 4V16M4 10H16"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CrossIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className="size-icon-sm"
    >
      <path
        d="M5 5L15 15M15 5L5 15"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** A memo the reader has attached, as this screen holds it. */
type SelectedMemo = Readonly<{
  memoId: string;
  snippet: string;
  postedAt: Date;
}>;

type FormState = { error: SerializedError | null };
const NO_ERROR: FormState = { error: null };

/**
 * The new-document editor (P-09, new mode).
 *
 * **This island owns the list of sources**, and it owns it because
 * attaching and detaching a memo is a change of list membership, which no
 * item-local state can express — it is the parent's. Nothing is written
 * until the save, so the list is plain state rather than an optimistic one:
 * there is no round trip per row to be optimistic about.
 *
 * The save is the mutation, and it goes through `useActionState`: the
 * button reports the flight, a failure keeps every field exactly as it was
 * so the retry is the same document, and success navigates to the document
 * that was just written.
 *
 * **The save button sits at the top of the sheet rather than in the page
 * header**, where the design puts it: the header is drawn by the route and
 * this form is a streamed island, so the pending state the button has to
 * report does not exist on the header's side of that boundary.
 *
 * **The edit mode is not here.** Loading an existing document, the change
 * reason field and the conflict warning belong to the slice that owns
 * editing; what this component knows is how to create.
 */
export function DocumentEditorBoard({
  topicId,
  topicName,
}: {
  topicId: string;
  topicName: string;
}) {
  const router = useRouter();
  const createDocument = useServerFn(createDocumentFn);
  const searchMemos = useServerFn(searchSourceMemosFn);
  const titleErrorId = useId();
  const pickerId = useId();

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [selected, setSelected] = useState<readonly SelectedMemo[]>([]);
  const [emptyTitleRejected, setEmptyTitleRejected] = useState(false);

  const [picking, setPicking] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [candidates, setCandidates] = useState<readonly SelectedMemo[]>([]);
  const [searched, setSearched] = useState(false);
  const [searching, startSearching] = useTransition();
  const [searchFailure, setSearchFailure] = useState<string | null>(null);

  const formMessageRef = useRef<HTMLParagraphElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const keywordRef = useRef<HTMLInputElement>(null);
  const pickerToggleRef = useRef<HTMLButtonElement>(null);

  // Derived rather than stored, so there is no slot that could still say
  // "empty" about a field that has since been typed into.
  const emptyTitle = emptyTitleRejected && title.trim().length === 0;

  const runSearch = (term: string) => {
    startSearching(async () => {
      try {
        const page = await searchMemos({
          data: { keyword: term.trim().length === 0 ? null : term },
        });
        setCandidates(
          page.items.map((item) => ({
            memoId: item.id,
            snippet: snippetOf(item.body),
            postedAt: item.postedAt,
          })),
        );
        setSearchFailure(null);
      } catch (error) {
        // The results are dropped along with the failure: leaving the last
        // keyword's memos under the banner would let a memo be attached from
        // a search that is no longer the one on screen.
        setCandidates([]);
        setSearchFailure(displayError(error));
      } finally {
        setSearched(true);
      }
    });
  };

  const openPicker = () => {
    setPicking(true);
    setSearched(false);
    setSearchFailure(null);
    runSearch(keyword);
    requestAnimationFrame(() => keywordRef.current?.focus());
  };

  const closePicker = () => {
    setPicking(false);
    pickerToggleRef.current?.focus();
  };

  const attach = (memo: SelectedMemo) => {
    setSelected((current) =>
      current.some((item) => item.memoId === memo.memoId)
        ? current
        : [...current, memo],
    );
  };

  const detach = (memoId: string) => {
    setSelected((current) => current.filter((item) => item.memoId !== memoId));
    // The row unmounts with the button that was pressed, so focus would fall
    // to `<body>` — out of the picker, where the Escape that closes it can no
    // longer be heard. The section's own control is where its actions start.
    requestAnimationFrame(() => pickerToggleRef.current?.focus());
  };

  const [formState, submit, saving] = useActionState<FormState>(async () => {
    // An untitled document is not a thing the domain has, and asking it to
    // say so costs a round trip — so this one never leaves the browser.
    if (title.trim().length === 0) {
      setEmptyTitleRejected(true);
      // The rejection still passes through the pending state, so the submit
      // button goes disabled and drops focus; the field the message points
      // at is where the reader has to end up.
      titleRef.current?.focus();
      return NO_ERROR;
    }
    try {
      const created = await createDocument({
        data: {
          topicId,
          title,
          body,
          sourceMemoIds: selected.map((memo) => memo.memoId),
        },
      });
      // Only the three screens this save changes are marked: the topic's
      // document list (P-07), the topic list, which draws a count of the
      // documents under each topic (P-06), and the timeline, where the memos
      // that became sources now link back. All three are cached rather than
      // on screen, so the mark leaves no invalid current match and the editor
      // this save is leaving is not fetched again on the way out.
      await router.invalidate({
        filter: (match) =>
          match.routeId === "/_app/topics_/$topicId" ||
          match.routeId === "/_app/topics" ||
          match.routeId === "/_app/",
      });
      await router.navigate({
        to: "/documents/$documentId",
        params: { documentId: created.id },
      });
      return NO_ERROR;
    } catch (error) {
      // Nothing is cleared: the retry is the same document, so what was
      // typed and what was attached both stay exactly as they are.
      return { error: extractSerializedError(error) };
    }
  }, NO_ERROR);

  // The mock sizes the body to its content; `rows={16}` is only the resting
  // shape it starts at. A document runs to hundreds of thousands of
  // characters, so a fixed box would put everything past the sixteenth line
  // behind an inner scrollbar and the writer would never see the whole of
  // what they wrote. `scrollHeight` is the content height exactly here, the
  // field carrying neither padding nor border, so re-measuring cannot creep
  // upwards.
  useEffect(() => {
    const node = bodyRef.current;
    if (node === null) return;
    node.style.height = "auto";
    if (body.length > 0) node.style.height = `${node.scrollHeight}px`;
  }, [body]);

  // The submit button is disabled while the save is in flight, so a failure
  // drops focus to `<body>`; the banner takes it, as in LoginForm.
  useEffect(() => {
    if (formState.error !== null) formMessageRef.current?.focus();
  }, [formState]);

  // Escape closes the picker, but only when it is the sources section the key
  // was pressed in. The popovers in this app listen on `document` because
  // focus is theirs while they are open; this section expands inline and
  // leaves the title and the body reachable, where Escape is how an IME takes
  // back a conversion — a listener that wide would pull the writer out of the
  // sentence they are in. So it is bound once on the section that holds every
  // control the picker can be reached from — the attached rows included — and
  // read as the key bubbles: splitting it across those controls leaves a hole
  // every time one is added, and nothing inside may drop focus to `<body>`,
  // which is why the row buttons go inert without going `disabled`.
  const closeOnEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (!picking || event.key !== "Escape" || event.nativeEvent.isComposing) {
      return;
    }
    closePicker();
  };

  const attachedIds = new Set(selected.map((memo) => memo.memoId));
  const full = selected.length >= SOURCE_MEMO_IDS_MAX;

  const settled = searched && !searching && searchFailure === null;
  // What is on screen, never what the search found: the query stops at
  // `SOURCE_MEMO_SEARCH_LIMIT` and there is no way to read past it, so a
  // count of the results would tell a reader who cannot see the list that
  // these are all of them.
  const truncated = settled && candidates.length >= SOURCE_MEMO_SEARCH_LIMIT;
  const noResults = settled && candidates.length === 0;
  const searchSummary = !settled
    ? ""
    : candidates.length === 0
      ? "該当するメモがありません"
      : truncated
        ? `${candidates.length}件を表示しています。一度に表示できる上限のため、続きはキーワードで絞り込んでください`
        : `${candidates.length}件を表示しています`;

  return (
    <form action={submit} aria-busy={saving}>
      <div className="flex items-center justify-end">
        <button type="submit" disabled={saving} className={SAVE_BUTTON}>
          {saving ? "保存中…" : "保存"}
        </button>
      </div>

      <p className="mt-md text-sm text-neutral-600">
        <Link
          to="/topics/$topicId"
          params={{ topicId }}
          className="rounded-sm text-neutral-600 no-underline transition-colors hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {topicName}
        </Link>
      </p>

      <input
        ref={titleRef}
        type="text"
        value={title}
        onChange={(event) => setTitle(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          // A lone text field submits its form on Enter, and Firefox and
          // Safari report the Enter that settles an IME conversion as an
          // ordinary `Enter` — so choosing the characters of a Japanese title
          // would save the document and navigate away from a body that has
          // not been written yet.
          event.preventDefault();
        }}
        placeholder="タイトル"
        aria-label="タイトル"
        aria-invalid={emptyTitle}
        aria-describedby={emptyTitle ? titleErrorId : undefined}
        maxLength={DOCUMENT_TITLE_MAX_LENGTH}
        className={`${EDITOR_FIELD} mt-sm text-xl font-bold leading-tight`}
      />
      {/* Announced but never focused: the reader is typing in the box right
          above it, and that box is what the message points at. */}
      {emptyTitle ? (
        <p id={titleErrorId} role="alert" className="mt-sm text-sm text-error">
          タイトルを入力してください
        </p>
      ) : null}

      <textarea
        ref={bodyRef}
        rows={16}
        value={body}
        onChange={(event) => setBody(event.currentTarget.value)}
        onKeyDown={(event) => {
          // A document body is a block of text, so Enter is a newline here
          // and the chord is what saves — the same rule the composer, the
          // memo editor and the topic description follow.
          if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) {
            return;
          }
          event.preventDefault();
          // The save button's `disabled` does not reach this path:
          // `requestSubmit()` names no submitter, so nothing consults it, and
          // `useActionState` queues a second dispatch instead of dropping it —
          // a chord pressed twice would create the document twice.
          if (saving) return;
          event.currentTarget.form?.requestSubmit();
        }}
        placeholder="本文を書く…"
        aria-label="本文（Ctrl+Enter / ⌘+Enter で保存）"
        maxLength={DOCUMENT_BODY_MAX_LENGTH}
        className={`${EDITOR_FIELD} mt-lg resize-none text-base leading-loose`}
      />

      <section
        aria-label="出典メモ"
        onKeyDown={closeOnEscape}
        className="mt-section border-t border-neutral-100 pt-lg"
      >
        {/* `h3` and not `h4`: the title of a document being written is an
            `<input>`, so this is the first heading under the route's `h2` —
            the level the reading screens give the same section. */}
        <h3 className="text-xs font-semibold tracking-label text-neutral-600">
          出典
        </h3>
        {selected.length > 0 ? (
          <ul className="mt-3">
            {selected.map((memo) => (
              <li
                key={memo.memoId}
                className={`${ROW} border-t border-neutral-100 first:border-t-0`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium tabular-nums tracking-label text-neutral-400">
                    {sourcePostedLabel(memo.postedAt)}
                  </span>
                  <span className="mt-1.5 line-clamp-2 text-base leading-relaxed wrap-break-word text-neutral-700">
                    {memo.snippet}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => detach(memo.memoId)}
                  aria-label="出典から外す"
                  className={ROW_ACTION}
                >
                  <CrossIcon />
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        <button
          type="button"
          ref={pickerToggleRef}
          onClick={() => {
            if (picking) {
              closePicker();
              return;
            }
            openPicker();
          }}
          disabled={!picking && full}
          aria-expanded={picking}
          aria-controls={picking ? pickerId : undefined}
          className={`${PILL_BUTTON} mt-md`}
        >
          {picking ? null : <PlusIcon />}
          {picking ? "閉じる" : "出典を追加"}
        </button>

        {picking ? (
          /* A landmark rather than a `<div>`: this region is a search
             facility. `block` covers user agents that do not know `<search>`
             yet and would lay it out inline. */
          <search
            id={pickerId}
            aria-label="出典にするメモを探す"
            className="mt-md block"
          >
            <div className="flex gap-sm">
              <input
                ref={keywordRef}
                type="search"
                value={keyword}
                onChange={(event) => setKeyword(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  // The picker lives inside the save form, so Enter would
                  // otherwise submit the document instead of searching.
                  event.preventDefault();
                  // Firefox and Safari report the Enter that settles an IME
                  // conversion as an ordinary `Enter`, so without this the
                  // first press of a Japanese keyword searches for whatever
                  // the reader had not finished choosing yet.
                  if (event.nativeEvent.isComposing || searching) return;
                  runSearch(keyword);
                }}
                placeholder="メモを検索"
                aria-label="出典にするメモを検索"
                maxLength={KEYWORD_MAX_LENGTH}
                className={FIELD}
              />
              <button
                type="button"
                onClick={() => runSearch(keyword)}
                disabled={searching}
                className={PILL_BUTTON}
              >
                {searching ? "検索中…" : "検索"}
              </button>
            </div>

            {searchFailure !== null ? (
              <div className="pt-sm">
                <FormMessage>{searchFailure}</FormMessage>
              </div>
            ) : null}

            {/* A failure announces itself through `FormMessage`'s
                `role="alert"`; without this, only the failing search would
                be heard and a successful one would land in silence. A
                failure is the one outcome this element does not carry — it
                stays empty while `FormMessage` speaks; every other outcome
                is carried here alone, so no wording is heard twice: it
                stands in for the list when the search found nothing, and it
                shows itself as a note under the list once the results are
                cut off at the limit, because a reader looking at the list
                has no other sign that there are older memos past the last
                row. A plain count is noise on a list that is already on
                screen, so that case stays announced-only. */}
            <p
              aria-live="polite"
              className={
                noResults
                  ? "py-lg text-sm text-neutral-500"
                  : truncated
                    ? "mt-sm text-xs text-neutral-500"
                    : "sr-only"
              }
            >
              {searchSummary}
            </p>

            {noResults ? null : (
              <ul className="mt-sm">
                {candidates.map((memo) => {
                  const attached = attachedIds.has(memo.memoId);
                  return (
                    <li
                      key={memo.memoId}
                      className={`${ROW} border-t border-neutral-100 first:border-t-0`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-medium tabular-nums tracking-label text-neutral-400">
                          {sourcePostedLabel(memo.postedAt)}
                        </span>
                        <span className="mt-1.5 line-clamp-2 text-base leading-relaxed wrap-break-word text-neutral-700">
                          {memo.snippet}
                        </span>
                      </span>
                      {/* `aria-disabled` rather than `disabled`, because the
                          press is what turns this very button inert and the
                          browser blurs a `disabled` element: focus would leave
                          the picker for `<body>` and take Escape with it. It
                          only announces the state, so the handler guards
                          itself. */}
                      <button
                        type="button"
                        onClick={() => {
                          if (attached || full) return;
                          attach(memo);
                        }}
                        aria-disabled={attached || full}
                        className={PILL_BUTTON}
                      >
                        {attached ? "追加済み" : "追加"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </search>
        ) : null}
      </section>

      {formState.error !== null ? (
        <div className="pt-md">
          <FormMessage ref={formMessageRef}>
            {displayError(formState.error)}
          </FormMessage>
        </div>
      ) : null}
    </form>
  );
}
