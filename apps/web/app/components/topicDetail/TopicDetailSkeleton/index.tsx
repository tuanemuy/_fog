import { Skeleton } from "@/components/ui/Skeleton";

const ROW_KEYS = ["a", "b", "c"] as const;

/**
 * Streaming placeholder for the topic detail screen, shaped like the real
 * DOM — the title, a line of description, a section label and a run of rows
 * each carrying a name above its meta line — so the content swaps in
 * without shifting the page. Keep it in step with `TopicDetailBoard`'s
 * spacing.
 */
export function TopicDetailSkeleton() {
  return (
    <section role="status" aria-live="polite">
      <span className="sr-only">読み込み中</span>
      <Skeleton className="h-skeleton-title w-56" />
      <Skeleton className="mt-2.5 h-skeleton-line w-full" />
      <div className="mt-section pt-lg">
        <Skeleton className="h-skeleton-line w-24" />
      </div>
      <div className="mt-3">
        {ROW_KEYS.map((key) => (
          <div key={key} className="py-row">
            <Skeleton className="h-skeleton-line w-48" />
            <Skeleton className="mt-1.5 h-skeleton-line w-24" />
          </div>
        ))}
      </div>
    </section>
  );
}
