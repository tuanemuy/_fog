import { Skeleton } from "@/components/ui/Skeleton";

const ROW_KEYS = ["a", "b", "c"] as const;

/**
 * Streaming placeholder for the topic list, shaped like the real DOM — the
 * two pill fields of the create form, then a run of rows each carrying a
 * name above its description — so the list swaps in without shifting what
 * is already on screen. Keep it in step with `TopicsBoard`'s spacing; the
 * bar heights are picked so a row's pair adds up to the height of the real
 * row, not so each bar equals the line box it stands in for — `--text-*`
 * carry no line height of their own, so the real boxes follow preflight's
 * `1.5`. Its limit: a name or a description that wraps to a second line
 * makes the real row taller than the one bar drawn for it, and the swap
 * shifts by that much there.
 */
export function TopicsSkeleton() {
  return (
    <section role="status" aria-live="polite">
      <span className="sr-only">読み込み中</span>
      <div className="flex flex-col gap-sm">
        <Skeleton className="h-11 w-full rounded-full" />
        <Skeleton className="h-11 w-full rounded-full" />
      </div>
      <div className="mt-lg">
        {ROW_KEYS.map((key) => (
          <div key={key} className="py-row">
            <Skeleton className="h-6 w-40" />
            <Skeleton className="mt-1.5 h-skeleton-line w-64" />
          </div>
        ))}
      </div>
    </section>
  );
}
