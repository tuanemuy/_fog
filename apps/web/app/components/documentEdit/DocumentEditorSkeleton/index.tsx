import { Skeleton } from "@/components/ui/Skeleton";

/**
 * Streaming placeholder for the document editor, shaped like the real DOM
 * — the save row, the topic line, the title field and the body box — so the
 * form swaps in without shifting the page. Keep it in step with
 * `DocumentEditorBoard`'s spacing.
 *
 * Its limit: `--text-xl` is a `clamp()` on the viewport, so the title bar
 * lands on the real height at a wide viewport and stands a few pixels tall
 * at a narrow one.
 */
export function DocumentEditorSkeleton() {
  return (
    <section role="status" aria-live="polite">
      <span className="sr-only">読み込み中</span>
      <div className="flex justify-end">
        <Skeleton className="h-8 w-20 rounded-full" />
      </div>
      <Skeleton className="mt-md h-skeleton-line w-24" />
      <Skeleton className="mt-sm h-skeleton-title w-full" />
      <Skeleton className="mt-lg h-64 w-full" />
    </section>
  );
}
