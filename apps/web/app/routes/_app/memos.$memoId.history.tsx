import { createFileRoute } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { renderServerComponent } from "@tanstack/react-start/rsc";
import { Suspense } from "react";
import { MemoHistorySkeleton } from "@/components/memoHistory/MemoHistorySkeleton";
import { MemoNotFound } from "@/components/memoHistory/MemoNotFound";
import { memoHistorySchema } from "@/components/memoHistory/schema";
import { MEMO_ID_MAX_LENGTH } from "@/components/timeline/schema";
import { Deferred } from "@/components/ui/Deferred";
import { TextLink } from "@/components/ui/TextLink";
import { errorResponseMiddleware } from "@/presentation/errorResponseMiddleware";
import { routeHead } from "@/presentation/head";
import { noStoreMiddleware } from "@/presentation/noStoreMiddleware";
import { validateInput } from "@/presentation/validator";

const PAGE_TITLE = "メモの履歴";

const renderHistory = createServerFn({ method: "GET" })
  .middleware([errorResponseMiddleware, noStoreMiddleware])
  // `memoId` comes out of the URL, so it is external input and is checked
  // at this boundary before any read runs.
  .inputValidator(validateInput(memoHistorySchema))
  .handler(async ({ data }) => {
    const { MemoHistoryFeed } = await import(
      "@/components/memoHistory/MemoHistoryFeed"
    );
    // Returned UNRESOLVED so the loader can forward it without awaiting;
    // awaiting here collapses back to a blocking render — no skeleton.
    return {
      Feed: renderServerComponent(<MemoHistoryFeed memoId={data.memoId} />),
    };
  });

export const Route = createFileRoute("/_app/memos/$memoId/history")({
  // MANDATORY for the streaming variant, on the same terms as the
  // timeline's: the loader data holds an unresolved promise, and under
  // `staleTime: 0` a revisit would produce a fresh one and drop the list
  // back to the skeleton. DEV keeps `0` so an HMR edit is picked up.
  staleTime: import.meta.env.DEV ? 0 : Number.POSITIVE_INFINITY,
  loader: async ({ params }) => {
    // An id this screen could never resolve is a state of the screen ("not
    // found", #P-05), not an error surface — so it is settled here, before
    // the server function, rather than by loosening its `inputValidator`:
    // an id the transport boundary would reject never reaches the read, and
    // one that is only whitespace would pass `min(1)` and then die on
    // `MemoId.create` outside the feed's `isNotFoundError` catch.
    if (
      params.memoId.trim().length === 0 ||
      params.memoId.length > MEMO_ID_MAX_LENGTH
    ) {
      return { Feed: null };
    }
    const { Feed } = await renderHistory({ data: { memoId: params.memoId } });
    return { Feed };
  },
  // The fragment's own skeleton is the only fallback: a route-level
  // pending component would show first on a client navigation and then be
  // replaced by the skeleton, which reads as two loads for one.
  pendingComponent: () => null,
  // **`routeHead` directly, not `navTitle`.** This screen is not one of
  // the global-nav destinations, so `NavPath` has no member for it.
  head: ({ match, params }) =>
    routeHead(match, {
      title: PAGE_TITLE,
      path: `/memos/${params.memoId}/history`,
    }),
  component: MemoHistoryPage,
});

const BACK_LINK =
  "inline-flex items-center justify-center rounded-md p-sm text-neutral-500 transition-colors hover:bg-bg-hover hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/**
 * The history of one memo (P-05).
 *
 * The way back is drawn here rather than inside the streamed fragment so
 * it is on screen from the first paint — including while the list is still
 * a skeleton, and including when the memo turns out not to exist.
 */
function MemoHistoryPage() {
  const { Feed } = Route.useLoaderData();
  return (
    <>
      <div className="-ml-sm flex items-center gap-xs">
        <TextLink to="/" aria-label="タイムラインへ戻る" className={BACK_LINK}>
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="none"
            className="size-icon-lg"
          >
            <path
              d="M12.5 4L6.5 10L12.5 16"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </TextLink>
        <h2 className="text-lg font-semibold">{PAGE_TITLE}</h2>
      </div>
      <div className="pt-lg">
        {Feed === null ? (
          // No skeleton and no `Suspense`: nothing was requested, so there is
          // nothing to wait for.
          <MemoNotFound />
        ) : (
          <Suspense fallback={<MemoHistorySkeleton />}>
            <Deferred promise={Feed} />
          </Suspense>
        )}
      </div>
    </>
  );
}
