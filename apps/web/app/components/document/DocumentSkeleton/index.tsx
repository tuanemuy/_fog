import { Skeleton } from "@/components/ui/Skeleton";

const LINE_KEYS = ["a", "b", "c", "d"] as const;

/**
 * Streaming placeholder for the document screen, shaped like the real DOM
 * — the topic line, the title, a meta line and a run of body lines — so
 * the content swaps in without shifting the page. Keep it in step with
 * `DocumentBoard`'s spacing.
 *
 * Its limit: `--text-xl` is a `clamp()` on the viewport, so the title block
 * lands on the real height at a wide viewport and stands a few pixels tall
 * at a narrow one. Its second limit: the body is drawn as four lines
 * whatever the document's real length, so a long one still shifts when it
 * arrives.
 */
export function DocumentSkeleton() {
  return (
    <section role="status" aria-live="polite">
      <span className="sr-only">読み込み中</span>
      <Skeleton className="h-skeleton-line w-24" />
      <Skeleton className="mt-sm h-skeleton-title w-64" />
      <Skeleton className="mt-2.5 h-skeleton-line w-40" />
      <div className="mt-section">
        {LINE_KEYS.map((key) => (
          <Skeleton
            key={key}
            className="mt-md h-skeleton-line w-full first:mt-0"
          />
        ))}
      </div>
    </section>
  );
}
