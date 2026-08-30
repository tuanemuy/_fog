import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";

/**
 * Renders a component that needs a router around it.
 *
 * `Link` reads its router from context and resolves its `to` against the
 * registered route tree, so a component carrying one cannot be rendered
 * bare. Mocking `Link` away would render it, but at the cost of the thing
 * most of these tests are about — where a row leads — so the harness
 * builds a real memory-history router instead and draws `ui` from the root
 * route's `component`.
 *
 * **The stub routes have to track the `to` values of whatever is under
 * test.** They are what `Link` resolves against; a `to` with no route
 * behind it does not build the href the test expects and the test goes
 * red.
 *
 * **Limit: the stubs are paths and nothing else.** They reproduce neither
 * the `/` route's `validateSearch` (`timelineSearchSchema.parse`) nor any
 * search serialization production configures, so a test asserting an href
 * is reading the URL *this harness* built. Change how production
 * serializes search and these tests stay green.
 */
export async function renderWithRouter(ui: ReactNode) {
  const rootRoute = createRootRoute({ component: () => ui });
  const routeTree = rootRoute.addChildren([
    createRoute({ getParentRoute: () => rootRoute, path: "/" }),
    createRoute({ getParentRoute: () => rootRoute, path: "/topics" }),
    createRoute({ getParentRoute: () => rootRoute, path: "/topics/$topicId" }),
    createRoute({
      getParentRoute: () => rootRoute,
      path: "/documents/$documentId",
    }),
    createRoute({
      getParentRoute: () => rootRoute,
      path: "/memos/$memoId/history",
    }),
  ]);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  // Without this the first commit renders nothing: the router resolves its
  // initial match asynchronously.
  await router.load();
  return render(<RouterProvider router={router} />);
}
