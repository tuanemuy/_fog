import { Skeleton } from "@/components/ui/Skeleton";

const ROW_KEYS = ["a", "b", "c"] as const;

/**
 * Streaming placeholder for the history list, shaped like the real DOM —
 * the section label, then a run of rows each carrying a timestamp above
 * its author line — so the list swaps in without shifting the page. Keep
 * it in step with `HistoryBoard`'s spacing.
 */
export function MemoHistorySkeleton() {
  return (
    <section role="status" aria-live="polite">
      <span className="sr-only">読み込み中</span>
      <Skeleton className="h-skeleton-line w-16" />
      <div className="mt-md flex flex-col">
        {ROW_KEYS.map((key) => (
          <div key={key} className="py-row">
            <Skeleton className="h-skeleton-line w-48" />
            <Skeleton className="mt-xs h-skeleton-line w-24" />
          </div>
        ))}
      </div>
    </section>
  );
}
