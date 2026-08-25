import { createFileRoute } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { renderServerComponent } from "@tanstack/react-start/rsc";
import { Suspense } from "react";
import { navTitle } from "@/components/layout/AppShell/navItems";
import { timelineSearchSchema } from "@/components/timeline/schema";
import { TimelineSkeleton } from "@/components/timeline/TimelineSkeleton";
import { Deferred } from "@/components/ui/Deferred";
import { errorResponseMiddleware } from "@/presentation/errorResponseMiddleware";
import { routeHead } from "@/presentation/head";
import { noStoreMiddleware } from "@/presentation/noStoreMiddleware";
import { validateInput } from "@/presentation/validator";

const renderTimeline = createServerFn({ method: "GET" })
  .middleware([errorResponseMiddleware, noStoreMiddleware])
  .inputValidator(validateInput(timelineSearchSchema))
  .handler(async ({ data }) => {
    const { TimelineFeed } = await import("@/components/timeline/TimelineFeed");
    // Returned UNRESOLVED so the loader can forward it without awaiting;
    // awaiting here collapses back to a blocking render — no skeleton.
    return { Feed: renderServerComponent(<TimelineFeed search={data} />) };
  });

export const Route = createFileRoute("/_app/")({
  // The URL is the transport boundary for the three things that decide
  // which read runs. `.catch(undefined)` on each field means a hand-edited
  // parameter falls back to the plain timeline instead of failing the
  // navigation.
  validateSearch: timelineSearchSchema.parse,
  loaderDeps: ({ search }) => search,
  // MANDATORY for the streaming variant: the loader data holds an
  // unresolved promise, and under `staleTime: 0` a revisit would produce a
  // fresh one and drop the list back to the skeleton. Freshness after a
  // post comes from the explicit `router.invalidate()`. DEV keeps `0` so an
  // HMR edit is picked up on the next navigation instead of being masked by
  // the cached promise — the same trade `__root.tsx` and
  // `docs/frontend_implementation_example.md` make, and it means a revisit
  // does drop to the skeleton under `pnpm dev`.
  staleTime: import.meta.env.DEV ? 0 : Number.POSITIVE_INFINITY,
  loader: async ({ deps }) => {
    const { Feed } = await renderTimeline({ data: deps });
    return { Feed };
  },
  // The fragment's own skeleton is the only fallback: a route-level
  // pending component would show first on a client navigation and then be
  // replaced by the skeleton, which reads as two loads for one.
  pendingComponent: () => null,
  head: ({ match }) => routeHead(match, { title: navTitle("/"), path: "/" }),
  component: TimelinePage,
});

function TimelinePage() {
  const { Feed } = Route.useLoaderData();
  return (
    <Suspense fallback={<TimelineSkeleton />}>
      <Deferred promise={Feed} />
    </Suspense>
  );
}
