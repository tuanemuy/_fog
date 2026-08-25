import { DEFAULT_TIMELINE_LIMIT } from "@repo/core/application/memo/getTimeline";
import { cache } from "react";
import { endOfDay } from "@/components/timeline/format";
import {
  type TimelineSearch,
  type TimelineView,
  toTimelineView,
} from "@/components/timeline/schema";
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
 * The head of the timeline, unfiltered — the list a positioned arrival
 * falls back to.
 *
 * The screen promises "通常のタイムラインを表示しています" when the memo
 * it was sent to is trashed or gone, and the usecase answers that case
 * with an empty page by design, so the fallback is a second read and not
 * a way of drawing the first one. `targetState` survives it because the
 * sentence is still owed; `targetMemoId` does not, because there is now
 * nothing to scroll to or highlight.
 */
async function fallbackToHead(
  userId: string,
  targetState: "trashed" | "notFound",
): Promise<TimelineSeed> {
  const page = await loadPage(userId, null);
  return {
    items: page.items,
    olderCursor: page.nextCursor,
    newerCursor: null,
    targetMemoId: null,
    targetState,
  };
}

async function readSeed(
  userId: string,
  view: TimelineView,
): Promise<TimelineSeed> {
  switch (view.mode) {
    case "memo": {
      const result = await loadAroundMemo(userId, view.memoId);
      if (result.targetState !== "found") {
        return fallbackToHead(userId, result.targetState);
      }
      return {
        items: result.items,
        olderCursor: result.olderCursor,
        newerCursor: result.newerCursor,
        targetMemoId: result.targetMemoId,
        targetState: result.targetState,
      };
    }
    case "date": {
      const at = endOfDay(view.date);
      if (at === null) {
        const page = await loadPage(userId, view.keyword);
        return {
          items: page.items,
          olderCursor: page.nextCursor,
          newerCursor: null,
          targetMemoId: null,
          targetState: null,
        };
      }
      const result = await loadAroundDate(userId, at, view.keyword);
      return {
        items: result.items,
        olderCursor: result.olderCursor,
        newerCursor: result.newerCursor,
        targetMemoId: null,
        targetState: null,
      };
    }
    default: {
      const page = await loadPage(userId, view.keyword);
      return {
        items: page.items,
        olderCursor: page.nextCursor,
        // Reading from the head means there is nothing newer to read.
        newerCursor: null,
        targetMemoId: null,
        targetState: null,
      };
    }
  }
}

/**
 * The timeline's data, fetched on the server and handed to the island that
 * owns the list from there on.
 *
 * **Which read runs is decided by the URL**, folded into the one value
 * `toTimelineView` derives; the island receives that same value, so the
 * filter the seed was read with and the filter the continuation is read
 * with cannot come apart.
 *
 * This leaf is streamed, so it renders outside `errorResponseMiddleware`
 * and carries its own guard — `requireUserId` included, since the reads
 * it can fail with are the ones the guard redacts and logs.
 */
export async function TimelineFeed({ search }: { search: TimelineSearch }) {
  const view = toTimelineView(search);

  const seed = await guardStreamedRender(async () =>
    readSeed(await requireUserId(), view),
  );

  return (
    <TimelineBoard
      seed={seed}
      view={view}
      pageSize={DEFAULT_TIMELINE_LIMIT}
      nowMs={Date.now()}
    />
  );
}
