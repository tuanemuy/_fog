import { createFileRoute } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { renderServerComponent } from "@tanstack/react-start/rsc";
import { Suspense } from "react";
import { navTitle } from "@/components/layout/AppShell/navItems";
import { TopicsSkeleton } from "@/components/topics/TopicsSkeleton";
import { Deferred } from "@/components/ui/Deferred";
import { errorResponseMiddleware } from "@/presentation/errorResponseMiddleware";
import { routeHead } from "@/presentation/head";
import { noStoreMiddleware } from "@/presentation/noStoreMiddleware";

const renderTopics = createServerFn({ method: "GET" })
  .middleware([errorResponseMiddleware, noStoreMiddleware])
  .handler(async () => {
    const { TopicsFeed } = await import("@/components/topics/TopicsFeed");
    // Returned UNRESOLVED so the loader can forward it without awaiting;
    // awaiting here collapses back to a blocking render — no skeleton.
    return { Feed: renderServerComponent(<TopicsFeed />) };
  });

export const Route = createFileRoute("/_app/topics")({
  // MANDATORY for the streaming variant: the loader data holds an
  // unresolved promise, and under `staleTime: 0` a revisit would produce a
  // fresh one and drop the list back to the skeleton. Freshness after a
  // create comes from the explicit `router.invalidate()`. DEV keeps `0` so
  // an HMR edit is picked up on the next navigation.
  staleTime: import.meta.env.DEV ? 0 : Number.POSITIVE_INFINITY,
  loader: async () => {
    const { Feed } = await renderTopics();
    return { Feed };
  },
  // The fragment's own skeleton is the only fallback: a route-level pending
  // component would show first on a client navigation and then be replaced
  // by the skeleton, which reads as two loads for one.
  pendingComponent: () => null,
  head: ({ match }) =>
    routeHead(match, { title: navTitle("/topics"), path: "/topics" }),
  component: TopicsPage,
});

function TopicsPage() {
  const { Feed } = Route.useLoaderData();
  return (
    <Suspense fallback={<TopicsSkeleton />}>
      <Deferred promise={Feed} />
    </Suspense>
  );
}
