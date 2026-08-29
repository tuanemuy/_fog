import { trippingIdentityGateway } from "@repo/core/application/__tests__/fakes";
import { trippingKnowledgeGateway } from "@repo/core/application/__tests__/fakes/fakeKnowledgeGateway";
import { trippingMemoGateway } from "@repo/core/application/__tests__/fakes/fakeMemoGateway";
import { installContainerStore } from "@repo/core/application/di/containerStore";
import type { RequestContainer } from "@repo/core/application/di/types";
import {
  isSystemError,
  SystemError,
  SystemErrorCode,
} from "@repo/core/application/errors";
import { createIdentityTuning } from "@repo/core/application/identity/tuning";
import { UuidV7Generator } from "@repo/core/application/ports/idGenerator";
import { ConsoleLogger } from "@repo/core/application/ports/logger";
import { content } from "@repo/core/config";
import { isRedirect } from "@tanstack/react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE_NAME } from "../sessionCookie";

const mocks = vi.hoisted(() => ({
  cookie: undefined as string | undefined,
  requestUrl: new URL("https://app.example/settings"),
  headers: [] as Array<readonly [string, string]>,
}));

// The factory body runs when `../currentUser` is first imported, which
// every test does lazily — so the constant is initialised by then and the
// mock cannot drift from the name the session writer actually uses.
vi.mock("@tanstack/react-start/server", () => ({
  getCookie: (name: string) =>
    name === SESSION_COOKIE_NAME ? mocks.cookie : undefined,
  getRequestUrl: () => mocks.requestUrl,
  setResponseHeader: (name: string, value: string) => {
    mocks.headers.push([name, value] as const);
  },
}));

const USER_ID = "01950000-0000-7000-8000-000000000001";
const NOW = new Date("2026-01-01T00:00:00.000Z");
const TOKEN = "payload.signature";
const SESSION_EPOCH = 2;

type Verified = { userId: string; sessionEpoch: number } | null;

/**
 * What the account read answers: a generation, the failure it raises, or
 * nothing at all.
 *
 * An account that was never initialised reaches here as
 * `SystemError(NOT_INITIALIZED)` — the User Data DO's gate refuses the
 * object before reading a row — so the suite drives that state by the
 * throw the production path actually produces. `null` is the other
 * state: an initialised object whose `account` row is gone.
 */
type AccountAnswer = number | SystemError | null;

let verifyCalls: ReadonlyArray<readonly [string, Date]>;
let accountReads: readonly string[];

function installContainer(
  verified: Verified,
  account: AccountAnswer = SESSION_EPOCH,
): void {
  verifyCalls = [];
  accountReads = [];
  const container = {
    config: { ...content, appUrl: "https://app.example" },
    identityGateway: trippingIdentityGateway(
      (name) => {
        throw new Error(`reading the session must not reach ${name}`);
      },
      {
        readAccountState: async (userId: string) => {
          accountReads = [...accountReads, userId];
          if (account === null) return null;
          if (typeof account !== "number") throw account;
          return {
            status: "active",
            sessionEpoch: account,
            resetVersion: 0,
          };
        },
      },
    ),
    identityTuning: createIdentityTuning(),
    memoGateway: trippingMemoGateway((name) => {
      throw new Error(`the presentation layer must not touch ${name}`);
    }),
    knowledgeGateway: trippingKnowledgeGateway((name) => {
      throw new Error(`the presentation layer must not touch ${name}`);
    }),
    passwordHasher: {
      hash: async () => {
        throw new Error("reading the session must not hash");
      },
      verify: async () => {
        throw new Error("reading the session must not verify a password");
      },
    },
    sessionCodec: {
      issue: async () => {
        throw new Error("reading the session must not issue a token");
      },
      verify: async (token: string, now: Date) => {
        verifyCalls = [...verifyCalls, [token, now]];
        return verified;
      },
    },
    clock: { now: () => NOW },
    idGenerator: UuidV7Generator,
    logger: ConsoleLogger,
  } satisfies RequestContainer;

  installContainerStore({ getStore: () => container });
}

async function currentUser() {
  return await import("../currentUser");
}

async function captureRedirect(): Promise<unknown> {
  const { requireUserId } = await currentUser();
  try {
    await requireUserId();
  } catch (error) {
    return error;
  }
  throw new Error("expected requireUserId to redirect");
}

beforeEach(() => {
  mocks.cookie = undefined;
  mocks.requestUrl = new URL("https://app.example/settings");
  mocks.headers = [];
});

describe("getCurrentUserId", () => {
  it("reads the session cookie and hands the token to the codec with the container clock", async () => {
    mocks.cookie = TOKEN;
    installContainer({ userId: USER_ID, sessionEpoch: SESSION_EPOCH });

    const { getCurrentUserId } = await currentUser();
    await expect(getCurrentUserId()).resolves.toBe(USER_ID);
    expect(verifyCalls).toEqual([[TOKEN, NOW]]);
  });

  it("reports nobody when the request carries no session cookie", async () => {
    installContainer({ userId: USER_ID, sessionEpoch: SESSION_EPOCH });

    const { getCurrentUserId } = await currentUser();
    await expect(getCurrentUserId()).resolves.toBeNull();
    // Not merely "returns null": a codec consulted without a token would
    // mean the cookie read is decorative.
    expect(verifyCalls).toEqual([]);
  });

  // A tampered or expired token is exactly a token the codec refuses, and
  // `verified?.userId ?? null` is the only thing standing between that
  // refusal and a signed-in session. Written as `verified.userId` it
  // would still typecheck against a codec that never returns null.
  it("reports nobody when the codec refuses the token", async () => {
    mocks.cookie = "tampered.token";
    installContainer(null);

    const { getCurrentUserId } = await currentUser();
    await expect(getCurrentUserId()).resolves.toBeNull();
    expect(verifyCalls).toEqual([["tampered.token", NOW]]);
  });
});

// `advanceSessionEpoch` is what a password change, a completed reset, an
// unlinked SSO credential and a withdrawal all reach for, and none of the
// four has a caller in shipped code yet. Without this comparison the port
// would be implemented and revoke nothing, so these tests are the only
// thing holding the guarantee up.
describe("the session generation check", () => {
  it("accepts a token issued under the account's current generation", async () => {
    mocks.cookie = TOKEN;
    installContainer(
      { userId: USER_ID, sessionEpoch: SESSION_EPOCH },
      SESSION_EPOCH,
    );

    const { getCurrentUserId } = await currentUser();
    await expect(getCurrentUserId()).resolves.toBe(USER_ID);
  });

  it("refuses a token issued before the generation advanced", async () => {
    mocks.cookie = TOKEN;
    installContainer(
      { userId: USER_ID, sessionEpoch: SESSION_EPOCH },
      SESSION_EPOCH + 1,
    );

    const { getCurrentUserId } = await currentUser();
    await expect(getCurrentUserId()).resolves.toBeNull();
  });

  // The half of the asymmetry this side owns: an initialised object whose
  // `account` row is gone names nobody, and naming nobody is what a
  // session check answers. `startSession` takes the same state as a broken
  // invariant instead — `session.test.ts` holds that leg.
  it("reports nobody when the account read comes back empty", async () => {
    mocks.cookie = TOKEN;
    installContainer({ userId: USER_ID, sessionEpoch: SESSION_EPOCH }, null);

    const { getCurrentUserId } = await currentUser();
    await expect(getCurrentUserId()).resolves.toBeNull();
    expect(accountReads).toEqual([USER_ID]);
  });

  // The only fold is `react.cache`'s, and it ends with the request — so a
  // second request re-reads the generation rather than answering from the
  // first. Anything held across containers here would be exactly the
  // window in which a revoked session still works.
  it("keeps no answer across requests and re-reads the generation", async () => {
    mocks.cookie = TOKEN;
    installContainer(
      { userId: USER_ID, sessionEpoch: SESSION_EPOCH },
      SESSION_EPOCH,
    );
    const { getCurrentUserId } = await currentUser();
    await expect(getCurrentUserId()).resolves.toBe(USER_ID);

    installContainer(
      { userId: USER_ID, sessionEpoch: SESSION_EPOCH },
      SESSION_EPOCH + 1,
    );
    await expect(getCurrentUserId()).resolves.toBeNull();
    expect(accountReads).toEqual([USER_ID]);
  });

  // Saying *why* a token was refused tells the holder what has happened to
  // the account behind it, so the three answers are one answer. The third
  // leg is driven by the throw the shipped gateway produces, not by a
  // `null` no production path returns.
  it("gives one indistinguishable answer to a refused signature, a stale generation and an account that is not there", async () => {
    const { getCurrentUserId } = await currentUser();
    const answers: Array<string | null> = [];

    mocks.cookie = "tampered.token";
    installContainer(null);
    answers.push(await getCurrentUserId());

    mocks.cookie = TOKEN;
    installContainer(
      { userId: USER_ID, sessionEpoch: SESSION_EPOCH },
      SESSION_EPOCH + 3,
    );
    answers.push(await getCurrentUserId());

    installContainer(
      { userId: USER_ID, sessionEpoch: SESSION_EPOCH },
      new SystemError(
        SystemErrorCode.NotInitialized,
        "This Durable Object has not been initialised",
      ),
    );
    answers.push(await getCurrentUserId());

    expect(answers).toEqual([null, null, null]);
  });

  // The translation is one code wide. Folding any other system failure
  // into "nobody" would send a broken deploy to `/login` instead of
  // surfacing it.
  it("lets a system failure that is not an uninitialised object through", async () => {
    mocks.cookie = TOKEN;
    installContainer(
      { userId: USER_ID, sessionEpoch: SESSION_EPOCH },
      new SystemError(SystemErrorCode.DatabaseError, "storage refused"),
    );

    const { getCurrentUserId } = await currentUser();
    let caught: unknown;
    try {
      await getCurrentUserId();
    } catch (error) {
      caught = error;
    }

    expect(isSystemError(caught)).toBe(true);
    expect(isSystemError(caught) && caught.code).toBe(
      SystemErrorCode.DatabaseError,
    );
  });

  it("turns a revoked session into the same redirect an expired one gets", async () => {
    mocks.cookie = TOKEN;
    installContainer(
      { userId: USER_ID, sessionEpoch: SESSION_EPOCH },
      SESSION_EPOCH + 1,
    );

    const caught = await captureRedirect();

    expect(isRedirect(caught)).toBe(true);
    expect(isRedirect(caught) && caught.options.to).toBe("/login");
    expect(isRedirect(caught) && caught.options.search).toEqual({
      redirect: "/settings",
    });
  });
});

describe("requireUserId", () => {
  // The header that keeps a logged-out back button from restoring a
  // protected screen is emitted here as belt-and-braces alongside
  // `noStoreMiddleware`, which is the authoritative point: the guard alone
  // runs too late for a streaming route. Router-level invalidation cannot
  // reach the browser's history / heuristic caches; only this header can.
  it("marks an authenticated response as uncacheable", async () => {
    mocks.cookie = TOKEN;
    installContainer({ userId: USER_ID, sessionEpoch: SESSION_EPOCH });

    const { requireUserId } = await currentUser();
    await expect(requireUserId()).resolves.toBe(USER_ID);

    expect(mocks.headers).toEqual([["cache-control", "no-store, private"]]);
  });

  it("sends a refused token back to the login screen rather than through", async () => {
    mocks.cookie = "expired.token";
    installContainer(null);

    const caught = await captureRedirect();

    expect(isRedirect(caught)).toBe(true);
    expect(isRedirect(caught) && caught.options.to).toBe("/login");
    expect(isRedirect(caught) && caught.options.search).toEqual({
      redirect: "/settings",
    });
  });

  // A token refused for a stale generation costs a Durable Object round
  // trip on every later navigation for as long as it stays in the browser.
  // The expiry cookie is written unconditionally, so clearing it neither
  // depends on nor discloses which of the three refusals happened.
  it("clears the session cookie whichever way the token was refused", async () => {
    const written: Array<readonly [string, string]> = [];

    mocks.cookie = "tampered.token";
    installContainer(null);
    await captureRedirect();
    written.push(...mocks.headers);

    mocks.headers = [];
    mocks.cookie = TOKEN;
    installContainer(
      { userId: USER_ID, sessionEpoch: SESSION_EPOCH },
      SESSION_EPOCH + 1,
    );
    await captureRedirect();
    written.push(...mocks.headers);

    mocks.headers = [];
    mocks.cookie = TOKEN;
    installContainer({ userId: USER_ID, sessionEpoch: SESSION_EPOCH }, null);
    await captureRedirect();
    written.push(...mocks.headers);

    expect(written).toHaveLength(3);
    for (const [name, value] of written) {
      expect(name).toBe("set-cookie");
      expect(value).toContain(`${SESSION_COOKIE_NAME}=;`);
      expect(value).toContain("Max-Age=0");
    }
  });
});
