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
  groupByDay,
  memoElementId,
  mergeTimelineItems,
  selectTimelineBody,
  timelineNotice,
} from "@/components/timeline/format";
import { MemoEntry } from "@/components/timeline/MemoEntry";
import {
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
 * The list as it currently stands, together with what continues it.
 *
 * The four move as one: a cursor that did not come from the same read as
 * the items beside it either re-reads memos already on screen or skips
 * past them, so they are one state and never four.
 */
type ListState = Readonly<{
  key: string;
  seed: TimelineSeed;
  items: readonly TimelineItemView[];
  olderCursor: string | null;
  newerCursor: string | null;
}>;

function seedList(key: string, seed: TimelineSeed): ListState {
  return {
    key,
    seed,
    items: seed.items,
    olderCursor: seed.olderCursor,
    newerCursor: seed.newerCursor,
  };
}

function idAt(
  items: readonly TimelineItemView[],
  index: number,
): string | null {
  const item = items[index];
  return item === undefined ? null : item.id;
}

/**
 * Takes a newly arrived seed, keeping whatever of the current list still
 * belongs under it.
 *
 * A **different view** is a different list, and the pages read on the
 * client have lost their starting point in it, so they go. The **same
 * view read again** — the `router.invalidate()` after a post — is the
 * list the reader is already looking at, and dropping ten pages of it
 * back to one because a memo was added is the surprise this avoids. The
 * cursors survive with the items they continue: the seed's own take over
 * only where the seed reaches as far as the merged list does.
 */
function rebaseList(
  current: ListState,
  key: string,
  seed: TimelineSeed,
): ListState {
  if (current.key !== key || seed.items.length === 0) {
    return seedList(key, seed);
  }
  const items = mergeTimelineItems(seed.items, current.items);
  return {
    key,
    seed,
    items,
    olderCursor:
      idAt(items, items.length - 1) === idAt(seed.items, seed.items.length - 1)
        ? seed.olderCursor
        : current.olderCursor,
    newerCursor:
      idAt(items, 0) === idAt(seed.items, 0)
        ? seed.newerCursor
        : current.newerCursor,
  };
}

/** Where an arrival scrolls to, and how that element is brought into view. */
type ScrollAnchor = Readonly<{
  elementId: string;
  block: ScrollLogicalPosition;
}>;

function appendPage(
  current: ListState,
  direction: "older" | "newer",
  page: Readonly<{
    items: readonly TimelineItemView[];
    nextCursor: string | null;
  }>,
): ListState {
  const known = new Set(current.items.map((item) => item.id));
  const fresh = page.items.filter((item) => !known.has(item.id));
  return {
    ...current,
    items:
      direction === "older"
        ? [...current.items, ...fresh]
        : [...fresh, ...current.items],
    olderCursor: direction === "older" ? page.nextCursor : current.olderCursor,
    newerCursor: direction === "newer" ? page.nextCursor : current.newerCursor,
  };
}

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
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dismissedNotice, setDismissedNotice] = useState(false);
  const [list, setList] = useState(() => seedList(viewKey, seed));

  // Re-base on the server value whenever it changes — a navigation, or the
  // `router.invalidate()` that follows a post. Adjusting during render is
  // what keeps a page read on the client from being replayed on top of a
  // list that no longer contains its starting point.
  if (list.seed !== seed || list.key !== viewKey) {
    setList(rebaseList(list, viewKey, seed));
    setLoadError(null);
    if (list.key !== viewKey) setDismissedNotice(false);
  }

  const [items, addPending] = useOptimistic(
    list.items,
    (current: readonly TimelineItemView[], pending: TimelineItemView) => [
      pending,
      ...current,
    ],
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
    if (atHead) addPending(pendingMemo(body, new Date()));
    try {
      await postMemo({ data: { body } });
      if (!atHead) await navigate({ to: "/", search: {} });
      await router.invalidate();
      return NO_ERROR;
    } catch (error) {
      // What was typed comes back, because the retry is the same memo.
      setDraft(body);
      return { error: extractSerializedError(error) };
    }
  }, NO_ERROR);

  const olderCursor = list.olderCursor;
  const newerCursor = list.newerCursor;

  const loadMore = useCallback(
    async (direction: "older" | "newer") => {
      const cursor = direction === "older" ? olderCursor : newerCursor;
      if (cursor === null || loading !== null) return;
      setLoading(direction);
      try {
        const page = await loadTimeline({
          data: { cursor, direction, limit: pageSize, keyword },
        });
        setList((current) => appendPage(current, direction, page));
        setLoadError(null);
      } catch (error) {
        setLoadError(displayError(error));
      } finally {
        setLoading(null);
      }
    },
    [keyword, loadTimeline, loading, newerCursor, olderCursor, pageSize],
  );

  // The sentinel is what turns scrolling into a read: it sits below the
  // last memo, and reaching it asks for the next page. The margin starts
  // the read slightly before it is on screen so the list rarely stops.
  //
  // A failed read disarms it. The sentinel is by definition in view when
  // a read was triggered, so re-observing after a failure re-fires at
  // once and the same failing request repeats without end — and without
  // leaving a gap for the retry below to be pressed in. Resuming is the
  // reader's to ask for.
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = sentinelRef.current;
    if (node === null || olderCursor === null || loadError !== null) return;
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
  }, [loadMore, olderCursor, loadError]);

  const retryLoad = () => {
    setLoadError(null);
    void loadMore("older");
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

  const scrolledTo = useRef<string | null>(null);
  useEffect(() => {
    if (anchor === null || scrolledTo.current === anchor.elementId) return;
    const element = document.getElementById(anchor.elementId);
    if (element === null) return;
    scrolledTo.current = anchor.elementId;
    element.scrollIntoView({ block: anchor.block, behavior: "smooth" });
  }, [anchor]);

  const filtering = keyword !== null;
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
    // reports the intermediate states on the way. Navigating on one would
    // clear the jump the reader is in the middle of replacing.
    if (value.length === 0) return;
    goTo({ ...(keyword === null ? {} : { keyword }), date: value });
  };

  return (
    <>
      <div className="flex flex-col gap-sm" aria-busy={changingView}>
        <search className={FILTER_BAR}>
          <form
            className="contents"
            onSubmit={(event) => {
              event.preventDefault();
              const field = new FormData(event.currentTarget).get("keyword");
              applyKeyword(String(field ?? ""));
            }}
          >
            <SearchIcon />
            {/* Keyed on the URL's own value: the field is uncontrolled, so
                without a remount the box would go on showing the keyword
                that was just cleared. */}
            <input
              key={keyword ?? ""}
              type="search"
              name="keyword"
              defaultValue={keyword ?? ""}
              placeholder="タイムラインを絞り込む…"
              aria-label="キーワードで絞り込む"
              maxLength={200}
              className="min-w-0 flex-1 border-none bg-transparent text-sm text-neutral-900 outline-none placeholder:text-neutral-400"
            />
            {filtering ? (
              <button
                type="button"
                aria-label="絞り込みを解除"
                onClick={() => applyKeyword("")}
                className={ICON_BUTTON}
              >
                <CloseIcon />
              </button>
            ) : null}
          </form>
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
          <DateField value={date} onPick={jumpTo} />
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

      {formState.error !== null ? (
        <div className="mt-lg">
          <FormMessage>{displayError(formState.error)}</FormMessage>
        </div>
      ) : null}

      {newerCursor !== null ? (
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

      {loadError !== null ? (
        <div className="mt-lg flex flex-col items-center gap-sm">
          <FormMessage>{loadError}</FormMessage>
          <button type="button" onClick={retryLoad} className={TEXT_ACTION}>
            もう一度読み込む
          </button>
        </div>
      ) : null}

      {loading === "older" ? (
        <div role="status" className={STATUS_ROW}>
          <Spinner />
          過去のメモを読み込み中
        </div>
      ) : null}

      <div ref={sentinelRef} aria-hidden="true" className="h-px" />
      {/* Clears the fixed composer, which is out of flow and would otherwise
          sit on top of the last memo. */}
      <div aria-hidden="true" className="h-[130px]" />

      <div className="pointer-events-none fixed inset-x-0 bottom-safe-b-xl z-10 flex justify-center px-2xl lg:left-sidebar xl:left-[calc(50vw-var(--container-max)/2+var(--sidebar-w))] xl:right-[calc(50vw-var(--container-max)/2)]">
        <form
          action={submit}
          aria-busy={isPosting}
          className="pointer-events-auto flex w-full max-w-[340px] items-center gap-md rounded-full bg-bg-input px-5 py-3.5 shadow-md backdrop-blur-md focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus md:max-w-[420px]"
        >
          <input
            type="text"
            name="body"
            value={draft}
            onChange={(event) => setDraft(event.currentTarget.value)}
            placeholder="メモを入力…"
            aria-label="メモを入力"
            maxLength={MEMO_BODY_MAX_LENGTH}
            className="min-w-0 flex-1 border-none bg-transparent text-base text-neutral-900 outline-none placeholder:text-neutral-400"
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
 * The day picker.
 *
 * Controlled, and re-seeded only when the URL's own day changes, so that
 * confirming a jump leaves the field — and the focus in it — exactly
 * where it was. A `key` on the URL value would remount instead, taking
 * the focus of a reader who was about to pick a second day.
 */
function DateField({
  value,
  onPick,
}: {
  value: string | null;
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
      aria-label="日付を指定して移動"
      onChange={(event) => {
        setField(event.currentTarget.value);
        onPick(event.currentTarget.value);
      }}
      className="min-w-0 flex-1 border-none bg-transparent text-sm text-neutral-900 outline-none"
    />
  );
}
