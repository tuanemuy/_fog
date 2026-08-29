import { Skeleton } from "@/components/ui/Skeleton";

/**
 * Streaming placeholder for the document editor, shaped like the real DOM
 * — the save row, the topic line, the title field, the body box and the
 * source section the form always draws — so the form swaps in without
 * shifting the page. Keep it in step with `DocumentEditorBoard`'s spacing.
 * The body bar's height is written as the real box's own arithmetic
 * (`rows={16}` × `--leading-loose` × `--text-base`) rather than as a picked
 * number, so retuning either token moves both boxes together.
 *
 * Its limit: `--text-xl` is a `clamp()` on the viewport, so the title bar
 * lands on the real height at a wide viewport and stands a few pixels tall
 * at a narrow one. Its second limit: the source list is drawn empty, which
 * is what a new document starts as — the editing slice, which opens with
 * rows already attached, will need its own shape.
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
      <Skeleton className="mt-lg h-[calc(16*var(--leading-loose)*var(--text-base))] w-full" />
      <div className="mt-section border-t border-neutral-100 pt-lg">
        <Skeleton className="h-skeleton-line w-12" />
        <Skeleton className="mt-md h-9 w-28 rounded-full" />
      </div>
    </section>
  );
}
