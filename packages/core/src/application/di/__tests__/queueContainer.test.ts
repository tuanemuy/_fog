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
