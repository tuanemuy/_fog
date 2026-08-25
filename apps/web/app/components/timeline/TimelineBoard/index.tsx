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
} from "react";
import {
  dayKey,
  dayLabel,
  relativeDayLabel,
} from "@/components/timeline/format";
import { MemoEntry } from "@/components/timeline/MemoEntry";
import { MEMO_BODY_MAX_LENGTH } from "@/components/timeline/schema";
import type { TimelineSeed } from "@/components/timeline/types";
import { FormMessage } from "@/components/ui/FormMessage";
import { displayError } from "@/presentation/errorDisplay";
import {
  extractSerializedError,
  type SerializedError,
} from "@/presentation/errorResponse";
import { loadTimelineFn, postMemoFn } from "./action";

const PAGE_SIZE = 50;

/** Marks the memo a submit is still waiting on. Never persisted. */
const PENDING_ID_PREFIX = "pending:";

type Props = {
  seed: TimelineSeed;
  keyword: string | null;
  date: string | null;
  /** Read once on the server so "今日" survives hydration unchanged. */
  nowMs: number;
};

type FormState = { error: SerializedError | null };
const NO_ERROR: FormState = { error: null };

type LoadedPages = { older: TimelineItemView[]; newer: TimelineItemView[] };
const NO_PAGES: LoadedPages = { older: [], newer: [] };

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

type DayGroup = Readonly<{
  key: string;
  label: string;
  sub: string | null;
  items: readonly TimelineItemView[];
}>;

/**
 * Splits the list into day headings.
 *
 * Grouping is a way of drawing the timeline and nothing the domain knows
 * about, which is why it happens here and not behind the usecase: a page
 * boundary falling inside a day must not turn into two headings for one
 * day, and only the side holding the whole rendered list can see that.
 */
function groupByDay(items: readonly TimelineItemView[], now: Date): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const item of items) {
    const key = dayKey(item.postedAt);
    const last = groups[groups.length - 1];
    if (last !== undefined && last.key === key) {
      groups[groups.length - 1] = { ...last, items: [...last.items, item] };
      continue;
    }
    groups.push({
      key,
      label: dayLabel(item.postedAt),
      sub: relativeDayLabel(item.postedAt, now),
      items: [item],
    });
  }
  return groups;
}

const FILTER_BAR =
  "flex items-center gap-sm rounded-full bg-neutral-50 px-md py-sm";

const ICON_BUTTON =
  "inline-flex cursor-pointer items-center justify-center rounded-sm p-xs text-neutral-500 transition-colors hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

const TEXT_ACTION =
  "cursor-pointer text-sm text-primary-dark underline transition-colors hover:text-primary-darker focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus focus-visible:rounded-sm";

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
export function TimelineBoard({ seed, keyword, date, nowMs }: Props) {
  const router = useRouter();
  const navigate = useNavigate();
  const postMemo = useServerFn(postMemoFn);
  const loadTimeline = useServerFn(loadTimelineFn);

  const [draft, setDraft] = useState("");
  const [loaded, setLoaded] = useState<LoadedPages>(NO_PAGES);
  const [olderCursor, setOlderCursor] = useState(seed.olderCursor);
  const [newerCursor, setNewerCursor] = useState(seed.newerCursor);
  const [loading, setLoading] = useState<"older" | "newer" | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dismissedNotice, setDismissedNotice] = useState(false);

  // Re-base on the server value whenever it changes — a navigation, or the
  // `router.invalidate()` that follows a post. Adjusting during render is
  // what keeps the pages read on the client from being replayed on top of
  // a list that no longer contains their starting point.
  const [snapshot, setSnapshot] = useState(seed);
  if (snapshot !== seed) {
    setSnapshot(seed);
    setLoaded(NO_PAGES);
    setOlderCursor(seed.olderCursor);
    setNewerCursor(seed.newerCursor);
    setLoadError(null);
    setDismissedNotice(false);
  }

  const serverItems = useMemo(
    () => [...loaded.newer, ...seed.items, ...loaded.older],
    [loaded, seed.items],
  );
  const [items, addPending] = useOptimistic(
    serverItems,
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
    addPending(pendingMemo(body, new Date()));
    try {
      await postMemo({ data: { body } });
      await router.invalidate();
      return NO_ERROR;
    } catch (error) {
      // What was typed comes back, because the retry is the same memo.
      setDraft(body);
      return { error: extractSerializedError(error) };
    }
  }, NO_ERROR);

  const loadMore = useCallback(
    async (direction: "older" | "newer") => {
      const cursor = direction === "older" ? olderCursor : newerCursor;
      if (cursor === null || loading !== null) return;
      setLoading(direction);
      try {
        const page = await loadTimeline({
          data: { cursor, direction, limit: PAGE_SIZE, keyword },
        });
        setLoaded((current) =>
          direction === "older"
            ? { ...current, older: [...current.older, ...page.items] }
            : { ...current, newer: [...page.items, ...current.newer] },
        );
        if (direction === "older") setOlderCursor(page.nextCursor);
        else setNewerCursor(page.nextCursor);
        setLoadError(null);
      } catch (error) {
        setLoadError(displayError(error));
      } finally {
        setLoading(null);
      }
    },
    [keyword, loadTimeline, loading, newerCursor, olderCursor],
  );

  // The sentinel is what turns scrolling into a read: it sits below the
  // last memo, and reaching it asks for the next page. The margin starts
  // the read slightly before it is on screen so the list rarely stops.
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = sentinelRef.current;
    if (node === null || olderCursor === null) return;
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
  }, [loadMore, olderCursor]);

  // A positioned arrival scrolls to its memo once, after the list it is in
  // has been painted.
  const scrolledTo = useRef<string | null>(null);
  useEffect(() => {
    const target = seed.targetMemoId;
    if (target === null || seed.targetState !== "found") return;
    if (scrolledTo.current === target) return;
    const element = document.getElementById(`memo-${target}`);
    if (element === null) return;
    scrolledTo.current = target;
    element.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [seed.targetMemoId, seed.targetState]);

  const filtering = keyword !== null;
  const positioned = date !== null || seed.targetMemoId !== null;
  const notice =
    seed.targetState === "trashed"
      ? "指定されたメモはゴミ箱にあります。通常のタイムラインを表示しています。"
      : seed.targetState === "notFound"
        ? "指定されたメモは見つかりませんでした。通常のタイムラインを表示しています。"
        : null;

  const clearView = () => {
    void navigate({ to: "/", search: {} });
  };

  const applyKeyword = (value: string) => {
    const trimmed = value.trim();
    void navigate({
      to: "/",
      search: trimmed.length === 0 ? {} : { keyword: trimmed },
    });
  };

  const jumpTo = (value: string) => {
    void navigate({
      to: "/",
      search: value.length === 0 ? {} : { date: value },
    });
  };

  return (
    <>
      <div className="flex flex-col gap-sm">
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
            {/* Keyed on the URL's own value: these fields are uncontrolled,
                so without a remount the box would go on showing the
                keyword that was just cleared. */}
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
                onClick={clearView}
                className={ICON_BUTTON}
              >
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
          <input
            key={date ?? ""}
            type="date"
            defaultValue={date ?? ""}
            aria-label="日付を指定して移動"
            onChange={(event) => jumpTo(event.currentTarget.value)}
            className="min-w-0 flex-1 border-none bg-transparent text-sm text-neutral-900 outline-none"
          />
          {positioned ? (
            <button type="button" onClick={clearView} className={TEXT_ACTION}>
              最新へ戻る
            </button>
          ) : null}
        </div>
      </div>

      {notice !== null && !dismissedNotice ? (
        <div className="mt-lg flex items-center justify-between gap-md rounded-md bg-warning-bg p-(--pad-input) text-sm text-warning-dark">
          <p role="status">{notice}</p>
          <button
            type="button"
            onClick={() => setDismissedNotice(true)}
            className={ICON_BUTTON}
            aria-label="通知を閉じる"
          >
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

      {items.length === 0 ? (
        <div className="py-2xl text-center">
          <p className="text-base text-neutral-600">
            {filtering
              ? "条件に一致するメモは見つかりませんでした"
              : "まだメモがありません"}
          </p>
          {filtering || positioned ? (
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
      ) : (
        <div>
          {groups.map((group) => (
            <section key={group.key}>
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
      )}

      {loadError !== null ? (
        <div className="mt-lg flex flex-col items-center gap-sm">
          <FormMessage>{loadError}</FormMessage>
          <button
            type="button"
            onClick={() => void loadMore("older")}
            className={TEXT_ACTION}
          >
            もう一度読み込む
          </button>
        </div>
      ) : null}

      {loading === "older" ? (
        <div
          role="status"
          className="flex items-center justify-center gap-sm pt-lg pb-sm text-xs font-medium tracking-label text-neutral-400"
        >
          <span
            aria-hidden="true"
            className="size-3.5 animate-spin rounded-full border-2 border-neutral-200 border-t-neutral-400 motion-reduce:animate-none"
          />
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
          </button>
        </form>
      </div>
    </>
  );
}
