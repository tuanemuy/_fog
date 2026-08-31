import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  rootRouteId,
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
 * test.** `Link` itself interpolates `to` / `params` without consulting the
 * route tree, so the tree is made load-bearing here instead: after the
 * render every internal `href` on the page is fed back through
 * `router.matchRoutes`, and an href that lands on nothing but the root
 * route throws. Add a component whose `to` has no stub behind it and the
 * test goes red naming the href.
 *
 * **Limit: what that check verifies is that the href built from `to` /
 * `params` hits a path in this route tree — nothing more.** The stubs
 * reproduce neither the `/` route's `validateSearch`
 * (`timelineSearchSchema.parse`) nor any search serialization production
 * configures, and the check reads only the pathname, so an asserted href's
 * search string is still the one *this harness* built. Change how
 * production serializes search and these tests stay green. Anchors that do
 * not start with `/` (external links, in-page fragments) are not checked
 * at all.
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
  const result = render(<RouterProvider router={router} />);
  assertHrefsHitTheRouteTree(result.container, router);
  return result;
}

function assertHrefsHitTheRouteTree(
  container: HTMLElement,
  router: { matchRoutes: (pathname: string) => Array<{ routeId: string }> },
) {
  for (const anchor of container.querySelectorAll("a[href]")) {
    const href = anchor.getAttribute("href") ?? "";
    if (!href.startsWith("/")) continue;
    const pathname = new URL(href, "http://harness.invalid").pathname;
    const matched = router.matchRoutes(pathname);
    const last = matched.at(-1);
    if (last === undefined || last.routeId === rootRouteId) {
      throw new Error(
        `renderWithRouter: the href ${href} matches no route in the harness's stub tree. Add the route it needs to renderWithRouter, or fix the \`to\` that built it.`,
      );
    }
  }
}
