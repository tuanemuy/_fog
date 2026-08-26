import type { TimelineItemView } from "@repo/core/application/memo/view";
import { mergeTimelineItems } from "@/components/timeline/format";
import type { TimelineSeed } from "@/components/timeline/types";

/**
 * The list as it currently stands, together with what continues it.
 *
 * The four move as one: a cursor that did not come from the same read as
 * the items beside it either re-reads memos already on screen or skips
 * past them, so they are one state and never four.
 *
 * `epoch` names the series of reads those four belong to. It counts up,
 * and only ever counts up, one step for every move that throws held items
 * away — a change of view, an emptied timeline, a seed that no longer
 * meets the list. A read issued before such a move continues a tail that
 * is no longer there, and `key` cannot say so on its own: it is a value,
 * so leaving a view and coming back to it makes it match again while the
 * list it named has already been rebuilt from one page.
 *
 * The two moves that produce one — `rebaseList` and `appendPage` — decide
 * where the next read starts, which is where a gap or a repeat in the
 * list would be made, so they sit out here as pure functions of their
 * arguments rather than inside the island, for the same reason
 * `format.ts` holds the shaping of a page.
 */
export type ListState = Readonly<{
  key: string;
  epoch: number;
  seed: TimelineSeed;
  items: readonly TimelineItemView[];
  olderCursor: string | null;
  newerCursor: string | null;
}>;

function replaceList(
  key: string,
  epoch: number,
  seed: TimelineSeed,
): ListState {
  return {
    key,
    epoch,
    seed,
    items: seed.items,
    olderCursor: seed.olderCursor,
    newerCursor: seed.newerCursor,
  };
}

export function seedList(key: string, seed: TimelineSeed): ListState {
  return replaceList(key, 0, seed);
}

export function idAt(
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
 *
 * The epoch moves exactly when held items did not survive — which is what
 * the merge decides, not the key: enough written elsewhere between two
 * reads of the *same* view leaves the seed and the list sharing nothing,
 * and `mergeTimelineItems` keeps the seed alone rather than hide a hole.
 */
export function rebaseList(
  current: ListState,
  key: string,
  seed: TimelineSeed,
): ListState {
  if (current.key !== key || seed.items.length === 0) {
    return replaceList(key, current.epoch + 1, seed);
  }
  const items = mergeTimelineItems(seed.items, current.items);
  const carried = new Set(items.map((item) => item.id));
  const held = current.items.every((item) => carried.has(item.id));
  return {
    key,
    epoch: held ? current.epoch : current.epoch + 1,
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

/**
 * Adds a page read from one end, and moves only that end's cursor.
 *
 * The page can overlap what is already held — a memo posted between the
 * two reads shifts everything after it — so ids already in the list are
 * dropped rather than drawn twice.
 *
 * `epoch` is the read series the request was issued under, and a page
 * belongs only to the list it was read from: a read still in flight when
 * the reader filters or jumps comes back describing a population this list
 * no longer is, and taking it in would both put memos the view excludes on
 * screen and continue from a cursor that walks another list. It is the
 * series and not the view key that is asked for, because a key comes back:
 * filter and unfilter — both sides cached, so both settle at once — and a
 * page read before that round trip would land on a list rebuilt from a
 * single seed, appending page five under page one and leaving everything
 * between them unreachable until a reload.
 */
export function appendPage(
  current: ListState,
  epoch: number,
  direction: "older" | "newer",
  page: Readonly<{
    items: readonly TimelineItemView[];
    nextCursor: string | null;
  }>,
): ListState {
  if (current.epoch !== epoch) return current;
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
