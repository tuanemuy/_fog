import { cache } from "react";
import { endOfDay } from "@/components/timeline/format";
import type { TimelineSearch } from "@/components/timeline/schema";
import { TimelineBoard } from "@/components/timeline/TimelineBoard";
import type { TimelineSeed } from "@/components/timeline/types";
import { requireUserId } from "@/presentation/currentUser";
import { guardStreamedRender } from "@/presentation/errorResponseMiddleware";
import { serverData } from "@/presentation/serverAction";

const loadPage = cache(
  serverData(
    () => import("@repo/core/application/memo/getTimeline"),
    async (
      { container },
      { getTimeline },
      userId: string,
      keyword: string | null,
    ) => getTimeline({ container, input: { userId, keyword } }),
  ),
);

const loadAroundDate = cache(
  serverData(
    () => import("@repo/core/application/memo/jumpToDate"),
    async (
      { container },
      { jumpToDate },
      userId: string,
      date: Date,
      keyword: string | null,
    ) => jumpToDate({ container, input: { userId, date, keyword } }),
  ),
);

const loadAroundMemo = cache(
  serverData(
    () => import("@repo/core/application/memo/showMemoInTimeline"),
    async (
      { container },
      { showMemoInTimeline },
      userId: string,
      memoId: string,
    ) => showMemoInTimeline({ container, input: { userId, memoId } }),
  ),
);

/**
 * A keyword that filters, or nothing.
 *
 * Blank is the same as absent all the way down — the repository collapses
 * it too — so a filter of spaces never becomes a search for spaces.
 */
function filterKeyword(raw: string | undefined): string | null {
  const trimmed = raw?.trim() ?? "";
  return trimmed.length === 0 ? null : trimmed;
}

/**
 * The timeline's data, fetched on the server and handed to the island that
 * owns the list from there on.
 *
 * **Which read runs is decided by the URL**, and the three are exclusive:
 * an arrival aimed at one memo wins over a date, and a date over the plain
 * head of the list. A positioned arrival deliberately drops the keyword —
 * being sent to a memo and then not shown it because a filter was still on
 * would be the one outcome the caller cannot have meant.
 *
 * This leaf is streamed, so it renders outside `errorResponseMiddleware`
 * and carries its own guard.
 */
export async function TimelineFeed({ search }: { search: TimelineSearch }) {
  const userId = await requireUserId();
  const keyword = filterKeyword(search.keyword);
  const jumpTo = search.date === undefined ? null : endOfDay(search.date);

  const seed = await guardStreamedRender(async (): Promise<TimelineSeed> => {
    if (search.memoId !== undefined) {
      const result = await loadAroundMemo(userId, search.memoId);
      return {
        items: result.items,
        olderCursor: result.olderCursor,
        newerCursor: result.newerCursor,
        targetMemoId: result.targetMemoId,
        targetState: result.targetState,
      };
    }
    if (jumpTo !== null) {
      const result = await loadAroundDate(userId, jumpTo, keyword);
      return {
        items: result.items,
        olderCursor: result.olderCursor,
        newerCursor: result.newerCursor,
        targetMemoId: null,
        targetState: null,
      };
    }
    const page = await loadPage(userId, keyword);
    return {
      items: page.items,
      olderCursor: page.nextCursor,
      // Reading from the head means there is nothing newer to read.
      newerCursor: null,
      targetMemoId: null,
      targetState: null,
    };
  });

  return (
    <TimelineBoard
      seed={seed}
      keyword={keyword}
      date={search.date ?? null}
      nowMs={Date.now()}
    />
  );
}
