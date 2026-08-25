import type { TimelineItemView } from "@repo/core/application/memo/view";
import { memo } from "react";
import { memoElementId, timeLabel } from "@/components/timeline/format";
import { MemoBodyText } from "@/components/timeline/memoText";

/**
 * One memo in the timeline.
 *
 * `id` is on the element because a positioned arrival scrolls to it, and
 * `highlighted` is what marks the memo that arrival was aimed at.
 *
 * `pending` is a memo that has been typed and not yet acknowledged. It is
 * dimmed rather than hidden or badged: the point of showing it at once is
 * that the list already reads the way it will, and anything louder would
 * undo that.
 *
 * **The per-memo action menu is deliberately absent.** Editing, history
 * and deletion belong to the slices that implement them; a menu whose
 * every item did nothing would be worse than no menu.
 *
 * **Memoized on purpose.** The composer's draft lives in the island that
 * owns the list, so every keystroke re-renders the whole timeline; `item`
 * is a reference straight off the loaded page and the other two props are
 * booleans, so the comparison holds and a body is re-parsed only when it
 * actually changes.
 */
export const MemoEntry = memo(function MemoEntry({
  item,
  highlighted = false,
  pending = false,
}: {
  item: TimelineItemView;
  highlighted?: boolean;
  pending?: boolean;
}) {
  return (
    <article
      id={memoElementId(item.id)}
      aria-current={highlighted ? "true" : undefined}
      className={`relative py-sm transition-colors ${
        highlighted ? "-mx-md rounded-md bg-primary-lighter px-md" : ""
      } ${pending ? "opacity-60" : ""}`}
    >
      <div className="flex items-center justify-between gap-sm">
        <span className="block text-xs font-medium tabular-nums tracking-label text-neutral-400">
          {timeLabel(item.postedAt)}
        </span>
        {pending ? (
          <span className="text-xs text-neutral-400">送信中…</span>
        ) : null}
      </div>
      <div className="pt-xs">
        <MemoBodyText body={item.body} />
      </div>
    </article>
  );
});
