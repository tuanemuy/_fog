import { IdentityDirectoryDurableObject } from "../identityDirectoryDurableObject";
import { UserDataDurableObject } from "../userDataDurableObject";

/**
 * Entry module for the Durable Object test project.
 *
 * `@cloudflare/vitest-pool-workers` runs this in the same isolate as the
 * tests, so `runInDurableObject` hands back the very instances the
 * bindings address.
 */
export { IdentityDirectoryDurableObject, UserDataDurableObject };

export default {
  fetch(): Response {
    return new Response("Not found", { status: 404 });
  },
};
