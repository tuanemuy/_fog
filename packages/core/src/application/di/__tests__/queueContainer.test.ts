import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DELIVERY_TUNING_DEFAULTS } from "../../delivery/tuning";
import { createQueueContainer, type ServerEnv } from "../serverCloudflare";

function env(): ServerEnv {
  return {
    DB: {} as ServerEnv["DB"],
    APP_URL: "http://localhost:8787",
    USER_DATA: {} as ServerEnv["USER_DATA"],
    IDENTITY_DIRECTORY: {} as ServerEnv["IDENTITY_DIRECTORY"],
  };
}

// The queue handlers are one of the two places the delivery tuning is
// built, and building it is where its constraints are checked. Doing that
// at module scope would make a violated constraint a top-level throw in
// the built Worker, so it would stop booting rather than failing on the
// path that needs the values.
describe("createQueueContainer", () => {
  it("builds the delivery tuning, so the constraint check runs on this path", () => {
    const container = createQueueContainer(env());
    expect(container.tuning).toEqual(DELIVERY_TUNING_DEFAULTS);
  });

  it("hands the consumers the Durable Object bindings and a mail sender", () => {
    const container = createQueueContainer(env());
    expect(Object.keys(container.bindings).sort()).toEqual([
      "IDENTITY_DIRECTORY",
      "USER_DATA",
    ]);
    expect(typeof container.mailSender.sendPasswordResetMail).toBe("function");
  });

  // No repository and no unit of work: a consumer makes no business
  // judgement, and it keeps no processed-event key either — idempotency
  // is declared per consumer, and this one holds none.
  it("carries no repository, no unit of work and no processed-event store", () => {
    const container = createQueueContainer(env());
    expect(Object.keys(container).sort()).toEqual([
      "bindings",
      "clock",
      "idGenerator",
      "logger",
      "mailSender",
      "tuning",
    ]);
  });
});

// `QueueContainer` carries a Cloudflare namespace binding, which is why it
// sits in this composition root instead of `di/types.ts`. Nothing in the
// type system stops that import from coming back, so the source is read
// here: `di/types.ts` is imported by presentation and application code
// alike, and one adapter import would spread the platform to all of them.
describe("application/di/types.ts", () => {
  it("names no adapter module", () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "..", "types.ts"),
      "utf8",
    );
    const imported = [...source.matchAll(/from\s+"([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(imported).not.toEqual([]);
    expect(
      imported.filter((specifier) => specifier.includes("adapters/")),
    ).toEqual([]);
  });
});
