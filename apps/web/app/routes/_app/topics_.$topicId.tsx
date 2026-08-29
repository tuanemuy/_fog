import { createFileRoute } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { renderServerComponent } from "@tanstack/react-start/rsc";
import { Suspense } from "react";
import { TopicDetailSkeleton } from "@/components/topicDetail/TopicDetailSkeleton";
import { TopicNotFound } from "@/components/topicDetail/TopicNotFound";
import {
  isDisplayableTopicId,
  topicDetailSchema,
} from "@/components/topics/schema";
import { Deferred } from "@/components/ui/Deferred";
import { TextLink } from "@/components/ui/TextLink";
import { errorResponseMiddleware } from "@/presentation/errorResponseMiddleware";
import { routeHead } from "@/presentation/head";
import { noStoreMiddleware } from "@/presentation/noStoreMiddleware";
import { validateInput } from "@/presentation/validator";

const PAGE_TITLE = "トピック詳細";

const renderTopicDetail = createServerFn({ method: "GET" })
  .middleware([errorResponseMiddleware, noStoreMiddleware])
  // `topicId` reached this call from the URL, so it is external input and
  // is checked here — the transport boundary — before any read runs.
  .inputValidator(validateInput(topicDetailSchema))
  .handler(async ({ data }) => {
    const { TopicDetailFeed } = await import(
      "@/components/topicDetail/TopicDetailFeed"
    );
    // Returned UNRESOLVED so the loader can forward it without awaiting;
    // awaiting here collapses back to a blocking render — no skeleton.
    return {
      Feed: renderServerComponent(<TopicDetailFeed topicId={data.topicId} />),
    };
  });

// **A non-nested route** — the trailing `_` on `topics` is what keeps this
// out from under `/topics`, which is a leaf that draws the list rather than
// a layout with an outlet.
export const Route = createFileRoute("/_app/topics_/$topicId")({
  // MANDATORY for the streaming variant, on the same terms as the list's:
  // the loader data holds an unresolved promise, and under `staleTime: 0` a
  // revisit would produce a fresh one and drop the page back to the
  // skeleton. DEV keeps `0` so an HMR edit is picked up.
  staleTime: import.meta.env.DEV ? 0 : Number.POSITIVE_INFINITY,
  loader: async ({ params }) => {
    // Settled before the server function so an id this screen could never
    // resolve becomes a state of the screen (#P-07) instead of an error
    // surface.
    if (!isDisplayableTopicId(params.topicId)) {
      return { Feed: null };
    }
    const { Feed } = await renderTopicDetail({
      data: { topicId: params.topicId },
    });
    return { Feed };
  },
  // The fragment's own skeleton is the only fallback: a route-level pending
  // component would show first on a client navigation and then be replaced
  // by the skeleton, which reads as two loads for one.
  pendingComponent: () => null,
  // **`routeHead` directly, not `navTitle`.** This screen is not one of the
  // global-nav destinations, so `NavPath` has no member for it.
  head: ({ match, params }) =>
    routeHead(match, {
      title: PAGE_TITLE,
      path: `/topics/${encodeURIComponent(params.topicId)}`,
    }),
  component: TopicDetailPage,
});

const BACK_LINK =
  "inline-flex items-center justify-center rounded-md p-sm text-neutral-500 transition-colors hover:bg-bg-hover hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/**
 * One topic (P-07).
 *
 * The way back is drawn here rather than inside the streamed fragment so it
 * is on screen from the first paint — including while the content is still
 * a skeleton, and including when the topic turns out not to exist.
 */
function TopicDetailPage() {
  const { Feed } = Route.useLoaderData();
  return (
    <>
      <div className="-ml-sm flex items-center gap-xs">
        <TextLink
          to="/topics"
          aria-label="トピック一覧へ戻る"
          className={BACK_LINK}
        >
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
      <div className="pt-md">
        {Feed === null ? (
          // No skeleton and no `Suspense`: nothing was requested, so there
          // is nothing to wait for.
          <TopicNotFound />
        ) : (
          <Suspense fallback={<TopicDetailSkeleton />}>
            <Deferred promise={Feed} />
          </Suspense>
        )}
      </div>
    </>
  );
}
