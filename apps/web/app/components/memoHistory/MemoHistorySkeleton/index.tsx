import { Skeleton } from "@/components/ui/Skeleton";

const ROW_KEYS = ["a", "b", "c"] as const;

/**
 * Streaming placeholder for the history list, shaped like the real DOM —
 * a run of rows, each carrying a timestamp above its author line, and then
 * the line of guidance that sits below the list — so it swaps in without
 * shifting the page. `HistoryBoard` opens on the rows themselves (its
 * heading is outside the Suspense boundary, `.thread/3/adr.md` ADR-004),
 * so there is no label bar above them. Keep it in step with
 * `HistoryBoard`'s spacing; the bar
 * heights are picked so a row's pair adds up to the height of the real
 * row, not so each bar equals the line box it stands in for — `--text-*`
 * carry no line height of their own, so the real boxes follow preflight's
 * `1.5`. Its limit: the guidance line below the list wraps to two lines at
 * a narrow width, and the swap drops by that much there.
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
