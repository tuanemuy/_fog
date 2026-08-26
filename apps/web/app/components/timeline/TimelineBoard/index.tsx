"use client";

import type { TimelineItemView } from "@repo/core/application/memo/view";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  useActionState,
  useCallback,
  useEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  dayElementId,
  dayJumpAnchor,
  endOfDay,
  groupByDay,
  memoElementId,
  selectTimelineBody,
  timelineNotice,
  toDateInputValue,
} from "@/components/timeline/format";
import {
  appendPage,
  rebaseList,
  seedList,
} from "@/components/timeline/listState";
import { MemoEntry } from "@/components/timeline/MemoEntry";
import {
  KEYWORD_MAX_LENGTH,
  MEMO_BODY_MAX_LENGTH,
  type TimelineSearch,
  type TimelineView,
  timelineViewKey,
  viewDate,
  viewKeyword,
} from "@/components/timeline/schema";
import type { TimelineSeed } from "@/components/timeline/types";
import { FormMessage } from "@/components/ui/FormMessage";
import { displayError } from "@/presentation/errorDisplay";
import {
  extractSerializedError,
  type SerializedError,
} from "@/presentation/errorResponse";
import { loadTimelineFn, postMemoFn } from "./action";

/** Marks the memo a submit is still waiting on. Never persisted. */
const PENDING_ID_PREFIX = "pending:";

const NO_PENDING: readonly TimelineItemView[] = [];

type Props = {
  seed: TimelineSeed;
  view: TimelineView;
  /** The usecase's own default, so seed and continuation page alike. */
  pageSize: number;
  /** Read once on the server so "今日" survives hydration unchanged. */
  nowMs: number;
};

type FormState = { error: SerializedError | null };
const NO_ERROR: FormState = { error: null };

function pendingMemo(body: string, at: Date): TimelineItemView {
  return {
    id: `${PENDING_ID_PREFIX}${at.getTime()}`,
    body,
    postedAt: at,
    updatedAt: at,
    latestRevisionNumber: 1,
    version: 0,
    sourceDocuments: [],
  };
}

/**
 * A continuation that failed, and which list asked for it from which end.
 *
 * The direction travels with the message because the recovery is not the
 * same on both ends: the retry has to re-read the side the reader asked
 * for, and only a failure on the older side may disarm the sentinel. The
 * read series travels with it for the same reason `ListState` carries one
 * — a read that failed after the reader moved on failed for a list that is
 * no longer on screen, and neither its message nor the sentinel it would
 * disarm belongs to the one that is.
 */
type LoadError = Readonly<{
  epoch: number;
  direction: "older" | "newer";
  message: string;
}>;

/** Where an arrival scrolls to, and how that element is brought into view. */
type ScrollAnchor = Readonly<{
  elementId: string;
  block: ScrollLogicalPosition;
}>;

const FILTER_BAR =
  "flex items-center gap-sm rounded-full bg-neutral-50 px-md py-sm";

const ICON_BUTTON =
  "inline-flex cursor-pointer items-center justify-center rounded-sm p-xs text-neutral-500 transition-colors hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

const TEXT_ACTION =
  "cursor-pointer text-sm text-primary-dark underline transition-colors hover:text-primary-darker focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus focus-visible:rounded-sm";

const STATUS_ROW =
  "flex items-center justify-center gap-sm pt-lg pb-sm text-xs font-medium tracking-label text-neutral-400";

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="size-3.5 animate-spin rounded-full border-2 border-neutral-200 border-t-neutral-400 motion-reduce:animate-none"
    />
  );
}

function SearchIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className="size-icon-sm flex-none text-neutral-500"
    >
      <circle cx="9" cy="9" r="5.5" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="M13.5 13.5L17 17"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CloseIcon() {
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
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

function LoadErrorNotice({
  error,
  onRetry,
}: {
  error: LoadError;
  onRetry: () => void;
}) {
  return (
    <div className="mt-lg flex flex-col items-center gap-sm">
      <FormMessage>{error.message}</FormMessage>
      <button type="button" onClick={onRetry} className={TEXT_ACTION}>
        {error.direction === "older"
          ? "もう一度読み込む"
          : "新しいメモをもう一度読み込む"}
      </button>
    </div>
  );
}

/**
 * The timeline, from the moment the server hands the first page over.
 *
 * **This island owns the list**, and it owns it because every change on
 * this screen is a change of membership: posting prepends, scrolling
 * appends, filtering and jumping replace it wholesale. An item-local
 * optimistic state cannot reach any of those — they are all the parent's.
 *
 * The composer sits in here for the same reason. It is drawn outside the
 * list (fixed to the bottom of the viewport) and survives the round trip,
 * so the submit is dispatched from its own form action while the optimistic
 * prepend happens here, where the list is.
 *
 * Filtering and jumping go through the URL rather than through state: they
 * are what the page *is*, so they belong somewhere a reload and a back
 * button can both reach. Everything else stays here.
 */
export function TimelineBoard({ seed, view, pageSize, nowMs }: Props) {
  const router = useRouter();
  const navigate = useNavigate();
  const postMemo = useServerFn(postMemoFn);
  const loadTimeline = useServerFn(loadTimelineFn);
  // Filtering and jumping are navigations, and the route deliberately has
  // no pending component: the fragment's `<Suspense>` is already mounted,
  // so the new list suspends behind the old one and nothing on screen
  // would otherwise move between the confirmation and the arrival.
  const [changingView, startViewChange] = useTransition();

  const keyword = viewKeyword(view);
  const date = viewDate(view);
  const viewKey = timelineViewKey(view);
  // Posting is always an act on the head of the timeline, so a composer
  // used from anywhere else is a request to go back there.
  const atHead = view.mode === "head" && view.keyword === null;

  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState<"older" | "newer" | null>(null);
  const [loadError, setLoadError] = useState<LoadError | null>(null);
  const [dismissedNotice, setDismissedNotice] = useState(false);
  const [list, setList] = useState(() => seedList(viewKey, seed));
  // Posts whose own read has not landed yet. They are held here rather
  // than only in `useOptimistic` because the loader forwards the RSC
  // promise unresolved: `router.invalidate()` resolves a round trip before
  // the seed carrying the new memo arrives, and an optimistic row that
  // ends with the action would blink out in between.
  const [posted, setPosted] = useState(NO_PENDING);

  // Re-base on the server value whenever it changes — a navigation, or the
  // `router.invalidate()` that follows a post. Adjusting during render is
  // what keeps a page read on the client from being replayed on top of a
  // list that no longer contains its starting point.
  if (list.seed !== seed || list.key !== viewKey) {
    setList(rebaseList(list, viewKey, seed));
    setLoadError(null);
    setPosted(NO_PENDING);
    if (list.key !== viewKey) setDismissedNotice(false);
  }

  // A failure that landed after the reader had already moved on answers
  // for a list that is no longer on screen.
  const activeError =
    loadError !== null && loadError.epoch === list.epoch ? loadError : null;

  const base = useMemo(
    () => (posted.length === 0 ? list.items : [...posted, ...list.items]),
    [posted, list.items],
  );

  const [items, addPending] = useOptimistic(
    base,
    (current: readonly TimelineItemView[], pending: TimelineItemView) =>
      current.some((item) => item.id === pending.id)
        ? current
        : [pending, ...current],
  );

  const now = useMemo(() => new Date(nowMs), [nowMs]);
  const groups = useMemo(() => groupByDay(items, now), [items, now]);

  const [formState, submit, isPosting] = useActionState<FormState>(async () => {
    const body = draft;
    // The empty case never reaches the server: an empty memo is not a
    // thing the domain has, and asking it to say so costs a round trip.
    if (body.trim().length === 0) return NO_ERROR;
    setDraft("");
    // Only the head of the timeline is a list the new memo belongs to.
    // Prepending it to a filtered or jumped-to list would show it where
    // it is not, and take it away again on the next read.
    const pending = atHead ? pendingMemo(body, new Date()) : null;
    if (pending !== null) {
      setPosted((current) => [pending, ...current]);
      addPending(pending);
    }
    try {
      await postMemo({ data: { body } });
      if (!atHead) await navigate({ to: "/", search: {} });
      await router.invalidate();
      return NO_ERROR;
    } catch (error) {
      // What was typed comes back, because the retry is the same memo.
      setDraft(body);
      if (pending !== null) {
        setPosted((current) =>
          current.filter((item) => item.id !== pending.id),
        );
      }
      return { error: extractSerializedError(error) };
    }
  }, NO_ERROR);

  const draftRef = useRef<HTMLTextAreaElement>(null);
  const formMessageRef = useRef<HTMLParagraphElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);

  // `rows={1}` is the resting shape from the mock; from there the box
  // follows what is in it, so a memo is written in the shape it is read.
  // Emptying it hands the height back to `rows`, which is what a posted
  // memo — and a cleared draft — returns the composer to.
  useEffect(() => {
    const node = draftRef.current;
    if (node === null) return;
    node.style.height = "auto";
    if (draft.length > 0) node.style.height = `${node.scrollHeight}px`;
  }, [draft]);

  // The spacer at the end of the list is what the composer — fixed, and so
  // out of flow — stands on, and it has to grow with it: under a long
  // draft a fixed spacer leaves the last memo behind the composer with no
  // way to bring it out, the spacer being the end of the page. The height
  // is observed rather than derived because it answers to three things at
  // once — the draft, `max-h-[30vh]`, and the failure drawn above the
  // form. The inset below the composer is counted twice: once for the
  // space it sits in, once as the same gap above it.
  useEffect(() => {
    const composer = composerRef.current;
    const spacer = spacerRef.current;
    if (composer === null || spacer === null) return;
    const publish = () => {
      const box = composer.getBoundingClientRect();
      spacer.style.setProperty(
        "--composer-clearance",
        `${box.height + (window.innerHeight - box.bottom) * 2}px`,
      );
    };
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(composer);
    return () => observer.disconnect();
  }, []);

  // The submit button is disabled while the post is in flight, so a
  // failure drops focus to `<body>`; the banner takes it, as in LoginForm.
  useEffect(() => {
    if (formState.error !== null) formMessageRef.current?.focus();
  }, [formState]);

  const olderCursor = list.olderCursor;
  const newerCursor = list.newerCursor;
  const epoch = list.epoch;

  const loadMore = useCallback(
    async (direction: "older" | "newer") => {
      const cursor = direction === "older" ? olderCursor : newerCursor;
      if (cursor === null || loading !== null) return;
      const issuedIn = epoch;
      setLoading(direction);
      try {
        const page = await loadTimeline({
          data: { cursor, direction, limit: pageSize, keyword },
        });
        setList((current) => appendPage(current, issuedIn, direction, page));
        // A read that succeeded answers for its own end of the list only;
        // a failure still standing on the other end — or on another list —
        // has not been resolved.
        setLoadError((current) =>
          current === null ||
          (current.epoch === issuedIn && current.direction === direction)
            ? null
            : current,
        );
      } catch (error) {
        setLoadError({
          epoch: issuedIn,
          direction,
          message: displayError(error),
        });
      } finally {
        setLoading(null);
      }
    },
    [epoch, keyword, loadTimeline, loading, newerCursor, olderCursor, pageSize],
  );

  // The sentinel is what turns scrolling into a read: it sits below the
  // last memo, and reaching it asks for the next page. The margin starts
  // the read slightly before it is on screen so the list rarely stops.
  //
  // A failed read of the older side disarms it. The sentinel is by
  // definition in view when a read was triggered, so re-observing after a
  // failure re-fires at once and the same failing request repeats without
  // end — and without leaving a gap for the retry below to be pressed in.
  // Resuming is the reader's to ask for. A failure on the newer side says
  // nothing about this end and leaves it armed.
  const olderFailed = activeError?.direction === "older";
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = sentinelRef.current;
    if (node === null || olderCursor === null || olderFailed) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadMore("older");
        }
      },
      { rootMargin: "300px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [loadMore, olderCursor, olderFailed]);

  const retryLoad = () => {
    if (activeError === null) return;
    const direction = activeError.direction;
    setLoadError(null);
    void loadMore(direction);
  };

  // Where an arrival has to land, once the list it is in has been
  // painted: the memo it names, or — for a jump — the day it asked for,
  // which the returned page opens roughly half a page above.
  const anchor = useMemo((): ScrollAnchor | null => {
    if (seed.targetState === "found" && seed.targetMemoId !== null) {
      return { elementId: memoElementId(seed.targetMemoId), block: "center" };
    }
    if (view.mode !== "date") return null;
    const elementId = dayJumpAnchor(seed.items, view.date);
    return elementId === null ? null : { elementId, block: "start" };
  }, [seed, view]);

  // What has been scrolled for is the arrival, not the element: reaching
  // the same memo again — a back navigation to the `?memoId=` the post
  // moved away from — is a new arrival and has to land again, and a name
  // it happens to share with the previous one must not swallow it.
  const scrolledFor = useRef<TimelineSeed | null>(null);
  useEffect(() => {
    if (anchor === null || scrolledFor.current === seed) return;
    const element = document.getElementById(anchor.elementId);
    if (element === null) return;
    scrolledFor.current = seed;
    element.scrollIntoView({ block: anchor.block, behavior: "smooth" });
  }, [anchor, seed]);

  const positioned = view.mode !== "head";
  const notice = timelineNotice(seed.targetState);
  const listBody = selectTimelineBody(items.length, view, seed.targetState);

  const goTo = (search: TimelineSearch) => {
    startViewChange(async () => {
      await navigate({ to: "/", search });
    });
  };

  const clearView = () => goTo({});

  // Both bars keep what the other one said: a filter and a day are two
  // narrowings of the same list, and dropping one while setting the other
  // is a state change nobody asked for.
  const applyKeyword = (value: string) => {
    const trimmed = value.trim();
    goTo({
      ...(date === null ? {} : { date }),
      ...(trimmed.length === 0 ? {} : { keyword: trimmed }),
    });
  };

  const jumpTo = (value: string) => {
    // `<input type="date">` reads empty until every segment is filled, and
    // reports the intermediate states on the way; a typed year can also
    // leave the four digits the URL accepts, or name a day that does not
    // exist. Navigating on any of those would either clear the jump being
    // replaced or put a value in the URL the route drops on arrival —
    // leaving the field pointing at a day the list is not on.
    if (endOfDay(value) === null) return;
    goTo({ ...(keyword === null ? {} : { keyword }), date: value });
  };

  return (
    <>
      <div className="flex flex-col gap-sm" aria-busy={changingView}>
        <search className={FILTER_BAR}>
          <KeywordField value={keyword} onApply={applyKeyword} />
        </search>

        <div className={FILTER_BAR}>
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="none"
            className="size-icon-sm flex-none text-neutral-500"
          >
            <rect
              x="3"
              y="4.5"
              width="14"
              height="12"
              rx="2.5"
              stroke="currentColor"
              strokeWidth="1.6"
            />
            <path
              d="M3 8.5H17M7 2.8V6M13 2.8V6"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
          <DateField value={date} max={toDateInputValue(now)} onPick={jumpTo} />
          {positioned ? (
            <button type="button" onClick={clearView} className={TEXT_ACTION}>
              最新へ戻る
            </button>
          ) : null}
        </div>
      </div>

      {changingView ? (
        <div role="status" className={STATUS_ROW}>
          <Spinner />
          タイムラインを読み込み中
        </div>
      ) : null}

      {notice !== null && !dismissedNotice ? (
        <div className="mt-lg flex items-center justify-between gap-md rounded-md bg-warning-bg p-(--pad-input) text-sm text-warning-dark">
          <p role="status">{notice}</p>
          <button
            type="button"
            onClick={() => setDismissedNotice(true)}
            className={ICON_BUTTON}
            aria-label="通知を閉じる"
          >
            <CloseIcon />
          </button>
        </div>
      ) : null}

      {/* The newer side continues by this button alone: there is no upward
          scroll-driven read, because P-04's feature list in
          `spec/pages/index.md` scopes the infinite scroll to the past.
          TC-07 step 2 of `spec/manual-tests/timeline.md` reads "scroll up
          and down" and does not agree with P-04; issue #89 tracks that. */}
      {activeError !== null && activeError.direction === "newer" ? (
        <LoadErrorNotice error={activeError} onRetry={retryLoad} />
      ) : newerCursor !== null ? (
        <div className="mt-lg flex justify-center">
          <button
            type="button"
            onClick={() => void loadMore("newer")}
            disabled={loading === "newer"}
            className={TEXT_ACTION}
          >
            {loading === "newer" ? "読み込み中…" : "新しいメモを読み込む"}
          </button>
        </div>
      ) : null}

      <div
        className={`transition-opacity ${changingView ? "opacity-50" : ""}`}
        aria-busy={changingView}
      >
        {listBody === "list" ? (
          <div>
            {groups.map((group) => (
              <section key={group.key} id={dayElementId(group.key)}>
                <h2 className="pt-lg pb-md text-sm font-semibold">
                  {group.label}
                  {group.sub !== null ? (
                    <span className="ml-sm text-xs font-normal text-neutral-400">
                      {group.sub}
                    </span>
                  ) : null}
                </h2>
                {group.items.map((item) => (
                  <MemoEntry
                    key={item.id}
                    item={item}
                    highlighted={item.id === seed.targetMemoId}
                    pending={item.id.startsWith(PENDING_ID_PREFIX)}
                  />
                ))}
              </section>
            ))}
          </div>
        ) : (
          <div className="py-2xl text-center">
            <p className="text-base text-neutral-600">
              {listBody === "noMatch"
                ? "条件に一致するメモは見つかりませんでした"
                : "まだメモがありません"}
            </p>
            {listBody === "noMatch" ? (
              <button
                type="button"
                onClick={clearView}
                className={`${TEXT_ACTION} mt-md`}
              >
                絞り込みを解除する
              </button>
            ) : (
              <p className="mt-sm text-sm text-neutral-500">
                下の入力欄から最初のメモを書いてみましょう。
              </p>
            )}
          </div>
        )}
      </div>

      {activeError !== null && activeError.direction === "older" ? (
        <LoadErrorNotice error={activeError} onRetry={retryLoad} />
      ) : null}

      {loading === "older" ? (
        <div role="status" className={STATUS_ROW}>
          <Spinner />
          過去のメモを読み込み中
        </div>
      ) : null}

      <div ref={sentinelRef} aria-hidden="true" className="h-px" />
      {/* Clears the fixed composer, which is out of flow and would otherwise
          sit on top of the last memo. The measured height takes over once
          the effect above has run; the fallback is the resting one. */}
      <div
        ref={spacerRef}
        aria-hidden="true"
        className="h-[var(--composer-clearance,130px)]"
      />

      <div
        ref={composerRef}
        className="pointer-events-none fixed inset-x-0 bottom-safe-b-xl z-10 flex flex-col items-center gap-sm px-2xl lg:left-sidebar xl:left-[calc(50vw-var(--container-max)/2+var(--sidebar-w))] xl:right-[calc(50vw-var(--container-max)/2)]"
      >
        {/* The failure belongs to the form that is fixed to the bottom of
            the viewport, so it is drawn there: a post made sixty memos
            down would otherwise report itself at the top of the list,
            off screen. */}
        {formState.error !== null ? (
          <div className="pointer-events-auto w-full max-w-[340px] md:max-w-[420px]">
            <FormMessage ref={formMessageRef}>
              {displayError(formState.error)}
            </FormMessage>
          </div>
        ) : null}

        <form
          action={submit}
          aria-busy={isPosting}
          className="pointer-events-auto flex w-full max-w-[340px] items-end gap-md rounded-full bg-bg-input px-5 py-3.5 shadow-md backdrop-blur-md focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus md:max-w-[420px]"
        >
          <textarea
            ref={draftRef}
            rows={1}
            name="body"
            value={draft}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              // A memo is a block of text — a list, a fenced block — so
              // Enter is a newline and the chord is what sends.
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="メモを入力…"
            aria-label="メモを入力（Ctrl+Enter / ⌘+Enter で投稿）"
            maxLength={MEMO_BODY_MAX_LENGTH}
            className="max-h-[30vh] min-w-0 flex-1 resize-none border-none bg-transparent text-base text-neutral-900 outline-none placeholder:text-neutral-400"
          />
          <button
            type="submit"
            aria-label="メモを投稿"
            disabled={isPosting || draft.trim().length === 0}
            className="flex flex-none cursor-pointer rounded-full p-xs text-neutral-500 transition-colors hover:text-primary disabled:cursor-default disabled:text-neutral-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {isPosting ? (
              <Spinner />
            ) : (
              <svg
                aria-hidden="true"
                viewBox="0 0 18 18"
                fill="none"
                className="size-icon-md"
              >
                <path
                  d="M9 3.5V14.5M3.5 9H14.5"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                />
              </svg>
            )}
          </button>
        </form>
      </div>
    </>
  );
}

/**
 * The filter box, together with the form that submits it.
 *
 * Controlled and re-seeded only when the URL's own keyword changes, for
 * the same reason `DateField` is: a `key` on the URL value would remount
 * the box on every confirmation, and the reader who was about to add a
 * word to the filter they just applied would be typing into `<body>`.
 */
function KeywordField({
  value,
  onApply,
}: {
  value: string | null;
  onApply: (value: string) => void;
}) {
  const [field, setField] = useState(value ?? "");
  const [fromUrl, setFromUrl] = useState(value);
  if (fromUrl !== value) {
    setFromUrl(value);
    setField(value ?? "");
  }

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        onApply(field);
      }}
    >
      <SearchIcon />
      <input
        type="search"
        name="keyword"
        value={field}
        onChange={(event) => setField(event.currentTarget.value)}
        placeholder="タイムラインを絞り込む…"
        aria-label="キーワードで絞り込む"
        maxLength={KEYWORD_MAX_LENGTH}
        className="min-w-0 flex-1 border-none bg-transparent text-sm text-neutral-900 outline-none placeholder:text-neutral-400"
      />
      {value !== null ? (
        <button
          type="button"
          aria-label="絞り込みを解除"
          onClick={() => onApply("")}
          className={ICON_BUTTON}
        >
          <CloseIcon />
        </button>
      ) : null}
    </form>
  );
}

/**
 * The day picker.
 *
 * Controlled, and re-seeded only when the URL's own day changes, so that
 * confirming a jump leaves the field — and the focus in it — exactly
 * where it was. A `key` on the URL value would remount instead, taking
 * the focus of a reader who was about to pick a second day.
 */
function DateField({
  value,
  max,
  onPick,
}: {
  value: string | null;
  /** Today in the display zone: there is nothing to read past it. */
  max: string;
  onPick: (value: string) => void;
}) {
  const [field, setField] = useState(value ?? "");
  const [fromUrl, setFromUrl] = useState(value);
  if (fromUrl !== value) {
    setFromUrl(value);
    setField(value ?? "");
  }

  return (
    <input
      type="date"
      value={field}
      max={max}
      aria-label="日付を指定して移動"
      onChange={(event) => {
        setField(event.currentTarget.value);
        onPick(event.currentTarget.value);
      }}
      className="min-w-0 flex-1 border-none bg-transparent text-sm text-neutral-900 outline-none"
    />
  );
}
