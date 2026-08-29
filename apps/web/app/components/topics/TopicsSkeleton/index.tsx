import { Skeleton } from "@/components/ui/Skeleton";

const ROW_KEYS = ["a", "b", "c"] as const;

/**
 * Streaming placeholder for the topic list, shaped like the real DOM — the
 * two pill fields of the create form, then a run of rows each carrying a
 * name above its description — so the list swaps in without shifting what
 * is already on screen. Keep it in step with `TopicsBoard`'s spacing.
 */
export function TopicsSkeleton() {
  return (
    <section role="status" aria-live="polite">
      <span className="sr-only">読み込み中</span>
      <div className="flex flex-col gap-sm">
        <Skeleton className="h-10 w-full rounded-full" />
        <Skeleton className="h-10 w-full rounded-full" />
      </div>
      <div className="mt-lg">
        {ROW_KEYS.map((key) => (
          <div key={key} className="py-row">
            <Skeleton className="h-skeleton-line w-40" />
            <Skeleton className="mt-1.5 h-skeleton-line w-64" />
          </div>
        ))}
      </div>
    </section>
  );
}
