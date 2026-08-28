import { Skeleton } from "@/components/ui/Skeleton";

const ENTRY_KEYS = ["a", "b", "c", "d"] as const;

/**
 * Streaming placeholder for the timeline, shaped like the real DOM — the
 * two filter bars, a day heading, then a run of entries each carrying a
 * time label above its text — so the list swaps in without shifting what
 * is already on screen. Keep it in step with `TimelineBoard`'s spacing.
 */
export function TimelineSkeleton() {
  return (
    <section role="status" aria-live="polite">
      <span className="sr-only">読み込み中</span>
      <div className="flex flex-col gap-sm">
        <Skeleton className="h-10 w-full rounded-full" />
        <Skeleton className="h-10 w-full rounded-full" />
      </div>
      <div className="pt-lg pb-md">
        <Skeleton className="h-skeleton-line w-24" />
      </div>
      {ENTRY_KEYS.map((key) => (
        <div key={key} className="py-sm">
          <Skeleton className="h-skeleton-line w-16" />
          <div className="pt-xs">
            <Skeleton className="mt-xs h-skeleton-line w-full" />
            <Skeleton className="mt-xs h-skeleton-line w-4/5" />
          </div>
        </div>
      ))}
    </section>
  );
}
