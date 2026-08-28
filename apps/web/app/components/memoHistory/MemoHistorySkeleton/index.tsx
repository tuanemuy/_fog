import { Skeleton } from "@/components/ui/Skeleton";

const ROW_KEYS = ["a", "b", "c"] as const;

/**
 * Streaming placeholder for the history list, shaped like the real DOM —
 * a run of rows, each carrying a timestamp above its author line, and then
 * the line of guidance that sits below the list — so it swaps in without
 * shifting the page. `HistoryBoard` opens on the rows themselves (its
 * heading is outside the Suspense boundary, ADR-004), so there is no label
 * bar above them. Keep it in step with `HistoryBoard`'s spacing; the bar
 * heights are the line boxes of the row's `text-base` (1.5rem) and
 * `text-xs` (1rem), which is what makes the swap land in place.
 */
export function MemoHistorySkeleton() {
  return (
    <section role="status" aria-live="polite">
      <span className="sr-only">読み込み中</span>
      <div className="flex flex-col">
        {ROW_KEYS.map((key) => (
          <div key={key} className="py-row">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="mt-xs h-skeleton-line w-24" />
          </div>
        ))}
      </div>
      <Skeleton className="mt-md h-skeleton-line w-64" />
    </section>
  );
}
