import { Skeleton } from "@/components/ui/Skeleton";

const ROW_KEYS = ["a", "b", "c"] as const;

/**
 * Streaming placeholder for the topic detail screen, shaped like the real
 * DOM — the title, a line of description, a section label and a run of rows
 * each carrying a name above its meta line — so the content swaps in
 * without shifting the page. Keep it in step with `TopicDetailBoard`'s
 * spacing; the bar heights are picked so a stack adds up to the height of
 * the real block, not so each bar equals the line box it stands in for —
 * `--text-*` carry no line height of their own, so the real boxes follow
 * preflight's `1.5`, and the title bar's spare height covers what the
 * description bar under it falls short by. Its limit: `--text-xl` is a
 * `clamp()` on the viewport, so the title block lands on the real height
 * at a wide viewport and stands a few pixels tall at a narrow one. Its
 * second limit: a name or a description that wraps to a second line makes
 * the real row taller than the one bar drawn for it.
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
            <Skeleton className="h-6 w-48" />
            <Skeleton className="mt-1.5 h-skeleton-line w-24" />
          </div>
        ))}
      </div>
    </section>
  );
}
