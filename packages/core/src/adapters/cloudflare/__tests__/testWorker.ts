import type { QueueContainer } from "@repo/core/application/di/serverCloudflare";
import { IdentityDirectoryDurableObject } from "../identityDirectoryDurableObject";
import { UserDataDurableObject } from "../userDataDurableObject";

/**
 * Entry module for the Durable Object test project.
 *
 * `@cloudflare/vitest-pool-workers` runs this in the same isolate as the
 * tests, so `runInDurableObject` hands back the very instances the
 * bindings address, and the queue container assembled here is the one the
 * handler tests drive.
 */
export { IdentityDirectoryDurableObject, UserDataDurableObject };

export type TestQueueContainer = QueueContainer;

export default {
  fetch(): Response {
    return new Response("Not found", { status: 404 });
  },
};
