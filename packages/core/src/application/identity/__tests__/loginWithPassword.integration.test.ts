import {
  createPbkdf2PasswordHasher,
  DEFAULT_PBKDF2_ITERATIONS,
} from "@repo/core/adapters/webcrypto/pbkdf2PasswordHasher";
import type { RequestContainer } from "@repo/core/application/di/types";
import {
  isSystemError,
  isValidationError,
  SystemError,
  SystemErrorCode,
} from "@repo/core/application/errors";
import { isBusinessRuleError } from "@repo/core/domain/error";
import type { PasswordHasher } from "@repo/core/domain/identity/ports/passwordHasher";
import {
  PasswordHash,
  PlainPassword,
} from "@repo/core/domain/identity/valueObject";
import { describe, expect, it } from "vitest";
import { FakePasswordHasher } from "../../__tests__/fakes";
import { loginWithPassword } from "../loginWithPassword";
import {
  capture,
  createTestContainer,
  inDirectoryStorage,
  inUserDataStorage,
  nextEmail,
  PASSWORD,
  type RegisteredAccount,
  registerAccount,
} from "./helpers";

const NOW = new Date("2026-06-01T00:00:00.000Z");
const FIXED_CLOCK = { now: () => NOW };

type Counters = Readonly<{
  failed_attempts: number;
  next_attempt_allowed_at: number | null;
}>;

function readCounters(account: RegisteredAccount): Promise<Counters> {
  return inDirectoryStorage(account.email, (storage) => {
    const row = storage.sql
      .exec<Counters>(
        "SELECT failed_attempts, next_attempt_allowed_at FROM credential_mappings WHERE credential_id = ?",
        account.credentialId,
      )
      .toArray()[0];
    if (!row) throw new Error("the seeded mapping row disappeared");
    return row;
  });
}

function updateMapping(
  account: RegisteredAccount,
  assignment: string,
  ...bindings: (string | number | null)[]
): Promise<void> {
  return inDirectoryStorage(account.email, (storage) => {
    storage.sql.exec(
      `UPDATE credential_mappings SET ${assignment} WHERE credential_id = ?`,
      ...bindings,
      account.credentialId,
    );
  });
}

const throwingVerify = (): PasswordHasher => {
  const delegate = new FakePasswordHasher();
  return {
    hash: (plain) => delegate.hash(plain),
    verify: async () => {
      throw new SystemError(
        SystemErrorCode.CryptoError,
        "WebCrypto refused to verify",
      );
    },
  };
};

function login(
  container: RequestContainer,
  email: string,
  password: string = PASSWORD,
): Promise<{ userId: string }> {
  return loginWithPassword({ container, input: { email, password } });
}

describe("loginWithPassword (integration)", () => {
  it("returns the userId for correct credentials (TC-loginWithPassword-001)", async () => {
    const container = createTestContainer();
    const { userId, email } = await registerAccount(container);

    await expect(login(container, email)).resolves.toEqual({ userId });
  });

  it("matches on the normalised address (TC-loginWithPassword-002)", async () => {
    const container = createTestContainer();
    const { userId, email } = await registerAccount(container);

    await expect(
      login(container, `  ${email.toUpperCase()}  `),
    ).resolves.toEqual({ userId });
  });

  it("rejects an unknown address as INVALID_CREDENTIALS (TC-loginWithPassword-003)", async () => {
    const container = createTestContainer();

    const error = await capture(() => login(container, nextEmail()));

    expect(isValidationError(error)).toBe(true);
    expect(isValidationError(error) && error.code).toBe("INVALID_CREDENTIALS");
  });

  it("rejects a wrong password as INVALID_CREDENTIALS (TC-loginWithPassword-004)", async () => {
    const container = createTestContainer();
    const { email } = await registerAccount(container);

    const error = await capture(() =>
      login(container, email, "wrong-password"),
    );

    expect(isValidationError(error)).toBe(true);
    expect(isValidationError(error) && error.code).toBe("INVALID_CREDENTIALS");
  });

  // An SSO-only account's email credential holds no verifier. Its writer
  // is #12, so the row is seeded — the state is what login has to answer
  // identically, not how it came about.
  it("does not reveal that an address carries no password material (TC-loginWithPassword-005)", async () => {
    const container = createTestContainer();
    const account = await registerAccount(container);
    await updateMapping(account, "password_verifier = NULL");

    const error = await capture(() => login(container, account.email));

    expect(isValidationError(error)).toBe(true);
    expect(isValidationError(error) && error.code).toBe("INVALID_CREDENTIALS");
    // Dummy material was used, so there was no comparison to count.
    expect(await readCounters(account)).toMatchObject({ failed_attempts: 0 });
  });

  it("converts a malformed address into INVALID_CREDENTIALS, not BusinessRuleError (TC-loginWithPassword-006)", async () => {
    const container = createTestContainer();

    const error = await capture(() => login(container, "not-an-email"));

    expect(isBusinessRuleError(error)).toBe(false);
    expect(isValidationError(error) && error.code).toBe("INVALID_CREDENTIALS");
  });

  it("converts a too-short password into INVALID_CREDENTIALS, not PasswordTooWeak (TC-loginWithPassword-007)", async () => {
    const container = createTestContainer();

    const error = await capture(() =>
      login(container, "user@example.com", "short"),
    );

    expect(isBusinessRuleError(error)).toBe(false);
    expect(isValidationError(error) && error.code).toBe("INVALID_CREDENTIALS");
  });

  // Every refusal in the system, serialized and compared against each
  // other: any difference in code, message or field is a way to probe
  // which addresses are registered and what has happened to them.
  it("answers every failure mode identically (TC-loginWithPassword-008)", async () => {
    const container = createTestContainer({ clock: FIXED_CLOCK });
    const wrongPassword = await registerAccount(container);
    const noVerifier = await registerAccount(container);
    await updateMapping(noVerifier, "password_verifier = NULL");
    const unreachable = await registerAccount(container);
    await inUserDataStorage(unreachable.userId, (storage) => {
      storage.sql.exec("DELETE FROM credential_locators");
    });
    const changing = await registerAccount(container);
    await updateMapping(changing, "change_state = 'pending'");
    const lockedOut = await registerAccount(container);
    await updateMapping(
      lockedOut,
      "failed_attempts = ?, next_attempt_allowed_at = ?",
      9,
      NOW.getTime() + 60_000,
    );

    const attempts: ReadonlyArray<readonly [string, string]> = [
      [nextEmail(), PASSWORD],
      [wrongPassword.email, "wrong-password"],
      [noVerifier.email, PASSWORD],
      ["not-an-email", PASSWORD],
      [wrongPassword.email, "short"],
      [unreachable.email, PASSWORD],
      [changing.email, PASSWORD],
      [lockedOut.email, PASSWORD],
    ];

    const serialized = [];
    for (const [email, password] of attempts) {
      const error = await capture(() => login(container, email, password));
      expect(isValidationError(error)).toBe(true);
      if (isValidationError(error)) serialized.push(error.toSerialized());
    }

    expect(serialized).toHaveLength(attempts.length);
    for (const entry of serialized) {
      expect(entry).toEqual(serialized[0]);
    }
    expect(serialized[0]).toEqual({
      kind: "validation",
      code: "INVALID_CREDENTIALS",
      message: "Invalid email or password",
      retryable: false,
    });
  });

  // The one case that pays for a real key derivation, because the
  // boundary being checked is the round trip through the shipped hasher.
  it("verifies an 8-character password through the real hasher (TC-loginWithPassword-009)", async () => {
    const container = createTestContainer({
      passwordHasher: createPbkdf2PasswordHasher({ iterations: 1_000 }),
    });
    const { userId, email, credentialId } = await registerAccount(
      container,
      nextEmail(),
      "pass1234",
    );

    await expect(login(container, email, "pass1234")).resolves.toEqual({
      userId,
    });

    const stored = await inDirectoryStorage(
      email,
      (storage) =>
        storage.sql
          .exec<{ password_verifier: string | null }>(
            "SELECT password_verifier FROM credential_mappings WHERE credential_id = ?",
            credentialId,
          )
          .toArray()[0]?.password_verifier,
    );
    expect(stored).toMatch(/^pbkdf2-sha512\$1000\$/);
    expect(stored).not.toContain("pass1234");
  });

  // A stored row that cannot be read back is drift, not a login answer:
  // it must not collapse into the same `INVALID_CREDENTIALS` every real
  // refusal uses, or a corrupted directory would look like a wrong
  // password forever.
  it("surfaces a lookup that cannot read its row as SystemError (TC-loginWithPassword-010)", async () => {
    const container = createTestContainer();
    const account = await registerAccount(container);
    await updateMapping(account, "credential_id = ''");

    const error = await capture(() => login(container, account.email));

    expect(isValidationError(error)).toBe(false);
    expect(isSystemError(error)).toBe(true);
    expect(isSystemError(error) && error.code).toBe("DATA_INTEGRITY_ERROR");
  });

  // Same line, drawn on the material rather than on the identity: the
  // column has no CHECK, so an empty verifier is a state the schema admits
  // and login must not verify against. Answering it with
  // `INVALID_CREDENTIALS` would report drift as a wrong password;
  // rebuilding a value object from it would answer with a third kind.
  it("surfaces an empty stored verifier as SystemError (TC-loginWithPassword-010)", async () => {
    const container = createTestContainer();
    const account = await registerAccount(container);
    await updateMapping(account, "password_verifier = ''");

    const error = await capture(() => login(container, account.email));

    expect(isValidationError(error)).toBe(false);
    expect(isBusinessRuleError(error)).toBe(false);
    expect(isSystemError(error) && error.code).toBe("DATA_INTEGRITY_ERROR");
  });

  it("distinguishes a failing verify computation from a mismatch (TC-loginWithPassword-011)", async () => {
    const seeding = createTestContainer();
    const { email } = await registerAccount(seeding);
    const container = createTestContainer({ passwordHasher: throwingVerify() });

    const error = await capture(() => login(container, email));

    expect(isValidationError(error)).toBe(false);
    expect(isSystemError(error) && error.code).toBe("CRYPTO_ERROR");
  });
});

// The reachability check is the authority, not the directory row: a
// correct password against a credential the account no longer holds is
// one half of a half-applied change, and letting it through is what would
// leave an account reachable with two passwords at once.
describe("the reachability check", () => {
  it("refuses a credential the account holds no locator for (TC-loginWithPassword-012)", async () => {
    const container = createTestContainer({ clock: FIXED_CLOCK });
    const account = await registerAccount(container);
    await inUserDataStorage(account.userId, (storage) => {
      storage.sql.exec("DELETE FROM credential_locators");
    });

    const error = await capture(() => login(container, account.email));

    expect(isValidationError(error) && error.code).toBe("INVALID_CREDENTIALS");
    // The verification itself succeeded — a failure would have been
    // reported here — so what refused is the reachability check alone.
    expect(await readCounters(account)).toEqual({
      failed_attempts: 0,
      next_attempt_allowed_at: null,
    });
  });

  it("refuses a locator whose version disagrees with the directory row (TC-loginWithPassword-013)", async () => {
    const container = createTestContainer({ clock: FIXED_CLOCK });
    const account = await registerAccount(container);
    await inUserDataStorage(account.userId, (storage) => {
      storage.sql.exec(
        "UPDATE credential_locators SET credential_version = credential_version + 3",
      );
    });

    const error = await capture(() => login(container, account.email));

    expect(isValidationError(error) && error.code).toBe("INVALID_CREDENTIALS");
    expect(await readCounters(account)).toEqual({
      failed_attempts: 0,
      next_attempt_allowed_at: null,
    });
  });

  // While the routing key rotates one credential holds a row per
  // generation. Requiring a particular one would refuse a login the
  // rotation is meant to be invisible to.
  it("signs in while two generations of the locator are held (TC-loginWithPassword-017)", async () => {
    const container = createTestContainer();
    const account = await registerAccount(container);

    const generations = await inUserDataStorage(account.userId, (storage) => {
      storage.sql.exec(
        `INSERT INTO credential_locators (
           credential_id, kind, hmac, generation, bucket_index,
           credential_version, status, usable_for_login, label,
           created_at, updated_at
         )
         SELECT credential_id, kind, hmac, generation + 1, bucket_index,
                credential_version, 'active', usable_for_login, label,
                created_at, updated_at
         FROM credential_locators`,
      );
      return storage.sql
        .exec<{ generation: number }>(
          "SELECT generation FROM credential_locators ORDER BY generation ASC",
        )
        .toArray()
        .map((row) => row.generation);
    });
    expect(generations).toHaveLength(2);

    await expect(login(container, account.email)).resolves.toEqual({
      userId: account.userId,
    });
  });
});

// Both states below fall to dummy material: the row exists, but nothing
// on it may be compared against. Neither reports anything, because no
// comparison against real material happened.
describe("credentials that fall to dummy material", () => {
  it.each(["pending", "advanced"] as const)(
    "refuses both the old and the new password while a change is %s (TC-loginWithPassword-014)",
    async (changeState) => {
      const container = createTestContainer({ clock: FIXED_CLOCK });
      const account = await registerAccount(container);
      await updateMapping(
        account,
        "change_state = ?, change_origin = 'password-change', pending_verifier = ?",
        changeState,
        await new FakePasswordHasher().hash(
          PlainPassword.create("new-password"),
        ),
      );

      for (const password of [PASSWORD, "new-password"]) {
        const error = await capture(() =>
          login(container, account.email, password),
        );
        expect(isValidationError(error) && error.code).toBe(
          "INVALID_CREDENTIALS",
        );
      }

      expect(await readCounters(account)).toMatchObject({
        failed_attempts: 0,
      });
    },
  );

  // Abuse rule (iii): a verification refused because the lockout was
  // still in force reports nothing at all. Advancing the counter here is
  // what would let an attacker renew the lockout indefinitely.
  it("answers a locked-out credential identically for a right and a wrong password, and counts neither (TC-loginWithPassword-015)", async () => {
    const container = createTestContainer({ clock: FIXED_CLOCK });
    const account = await registerAccount(container);
    const lockedUntil = NOW.getTime() + 60_000;
    await updateMapping(
      account,
      "failed_attempts = ?, next_attempt_allowed_at = ?",
      7,
      lockedUntil,
    );

    const answers = [];
    for (const password of [PASSWORD, "wrong-password"]) {
      const error = await capture(() =>
        login(container, account.email, password),
      );
      expect(isValidationError(error)).toBe(true);
      if (isValidationError(error)) answers.push(error.toSerialized());
    }

    expect(answers[0]).toEqual(answers[1]);
    expect(await readCounters(account)).toEqual({
      failed_attempts: 7,
      next_attempt_allowed_at: lockedUntil,
    });
  });
});

describe("reporting how a verification went (TC-loginWithPassword-016)", () => {
  it("advances the counter on a failed comparison and stamps the moment the decay measures from", async () => {
    const container = createTestContainer({ clock: FIXED_CLOCK });
    const account = await registerAccount(container);

    await capture(() => login(container, account.email, "wrong-password"));

    // Below the threshold the next attempt is immediate — and the
    // timestamp is written anyway, because it is what the decay measures
    // from.
    expect(await readCounters(account)).toEqual({
      failed_attempts: 1,
      next_attempt_allowed_at: NOW.getTime(),
    });

    await capture(() => login(container, account.email, "wrong-password"));
    expect(await readCounters(account)).toMatchObject({ failed_attempts: 2 });
  });

  it("resets the counter and lifts the lockout on a successful login", async () => {
    const container = createTestContainer({ clock: FIXED_CLOCK });
    const account = await registerAccount(container);
    await updateMapping(
      account,
      "failed_attempts = ?, next_attempt_allowed_at = ?",
      3,
      NOW.getTime() - 60_000,
    );

    await expect(login(container, account.email)).resolves.toEqual({
      userId: account.userId,
    });

    expect(await readCounters(account)).toEqual({
      failed_attempts: 0,
      next_attempt_allowed_at: null,
    });
  });

  // Every attempt reads the counters, pays for a key derivation and only
  // then reports, so attempts that overlap on one credential all compute
  // from the same read. If the report overwrote the row, the counter would
  // land at one however many attempts were in flight, and raising the
  // parallelism would be enough to keep guessing without ever reaching a
  // lockout. The hasher here holds both attempts until both have read.
  it("counts every overlapping failure that computed from the same read", async () => {
    let atTheHasher = 0;
    let admit = (): void => undefined;
    const bothHaveRead = new Promise<void>((resolve) => {
      admit = resolve;
    });
    const delegate = new FakePasswordHasher();
    const container = createTestContainer({
      clock: FIXED_CLOCK,
      passwordHasher: {
        hash: (plain) => delegate.hash(plain),
        verify: async (plain, hash) => {
          atTheHasher += 1;
          if (atTheHasher === 2) admit();
          await bothHaveRead;
          return delegate.verify(plain, hash);
        },
      },
    });
    const account = await registerAccount(container);

    await Promise.all([
      capture(() => login(container, account.email, "wrong-password")),
      capture(() => login(container, account.email, "wrong-password")),
    ]);

    expect(await readCounters(account)).toEqual({
      failed_attempts: 2,
      next_attempt_allowed_at: NOW.getTime(),
    });
  });

  // The other half of that: the row has to accept a report that lowers it,
  // or abuse rule (ii) never reaches storage. A counter left standing at
  // whatever an old burst pushed it to makes the *second* mistyped
  // password after a quiet spell a full-ceiling lockout, which is an
  // account-level denial of service anyone who knows the address can arm.
  it("stores the decayed counter, so two failures after a quiet spell do not lock the owner out", async () => {
    let nowMs = NOW.getTime();
    const container = createTestContainer({
      clock: { now: () => new Date(nowMs) },
    });
    const decayMs = container.identityTuning.loginAttemptDecayMs;
    const account = await registerAccount(container);
    await updateMapping(
      account,
      "failed_attempts = ?, next_attempt_allowed_at = ?",
      20,
      nowMs - decayMs * 20,
    );

    await capture(() => login(container, account.email, "wrong-password"));
    expect(await readCounters(account)).toEqual({
      failed_attempts: 1,
      next_attempt_allowed_at: nowMs,
    });

    nowMs += 1_000;
    await capture(() => login(container, account.email, "wrong-password"));
    expect(await readCounters(account)).toEqual({
      failed_attempts: 2,
      next_attempt_allowed_at: nowMs,
    });

    await expect(login(container, account.email)).resolves.toEqual({
      userId: account.userId,
    });
  });

  // A correct password against an unreachable credential must not clear a
  // lockout: success is reported only once the login has actually
  // succeeded.
  it("does not report a success the reachability check refused", async () => {
    const container = createTestContainer({ clock: FIXED_CLOCK });
    const account = await registerAccount(container);
    await updateMapping(
      account,
      "failed_attempts = ?, next_attempt_allowed_at = ?",
      3,
      NOW.getTime() - 60_000,
    );
    await inUserDataStorage(account.userId, (storage) => {
      storage.sql.exec("DELETE FROM credential_locators");
    });

    await capture(() => login(container, account.email));

    expect(await readCounters(account)).toMatchObject({ failed_attempts: 3 });
  });
});

// The serialized answers are identical; response time has to be too, or
// the wall clock reports what the message refuses to. Counting
// verifications is the observable stand-in for that cost.
describe("timing equalisation", () => {
  it("pays for one verification on every credential path, matched or not", async () => {
    const counted: string[] = [];
    const delegate = new FakePasswordHasher();
    const container = createTestContainer({
      passwordHasher: {
        hash: (plain) => delegate.hash(plain),
        verify: async (plain, hash) => {
          counted.push(hash);
          return delegate.verify(plain, hash);
        },
      },
    });
    const account = await registerAccount(container);
    const noVerifier = await registerAccount(container);
    await updateMapping(noVerifier, "password_verifier = NULL");
    counted.length = 0;

    for (const email of [nextEmail(), noVerifier.email, account.email]) {
      await capture(() => login(container, email, "wrong-password"));
    }

    // Per path, not just the total: a total of three also holds when one
    // path burns twice and another not at all, which is the equalisation
    // being broken.
    expect(counted).toHaveLength(3);
    const [unknownAddress, withoutVerifier, passwordAccount] = counted;
    expect(unknownAddress).toBe(withoutVerifier);
    expect(unknownAddress).not.toBe(passwordAccount);
  });

  // `burnVerificationTime` swallows a throw, so an iteration count outside
  // the accepted range, a typo in the constant or an encoding this adapter
  // cannot read would make the equalisation cost nothing while every other
  // assertion stayed green. The fake never parses its input, so this is
  // the only place that notices.
  it("burns against a hash the production hasher derives from, not just any string", async () => {
    const burnt: string[] = [];
    const delegate = new FakePasswordHasher();
    const container = createTestContainer({
      passwordHasher: {
        hash: (plain) => delegate.hash(plain),
        verify: async (plain, hash) => {
          burnt.push(hash);
          return delegate.verify(plain, hash);
        },
      },
    });

    await capture(() => login(container, nextEmail()));

    expect(burnt).toHaveLength(1);
    const dummy = burnt[0] ?? "";
    await expect(
      createPbkdf2PasswordHasher().verify(
        PlainPassword.create(PASSWORD),
        PasswordHash.create(dummy),
      ),
    ).resolves.toBe(false);
    expect(dummy).toMatch(
      new RegExp(`^pbkdf2-sha512\\$${DEFAULT_PBKDF2_ITERATIONS}\\$`),
    );
  });

  // The other half of that swallow: a hasher which cannot read the dummy
  // degrades the equalisation rather than turning an unknown address into
  // a 500.
  it("keeps an unknown address at INVALID_CREDENTIALS when the burn itself throws", async () => {
    const container = createTestContainer({ passwordHasher: throwingVerify() });

    const error = await capture(() => login(container, nextEmail()));

    expect(isSystemError(error)).toBe(false);
    expect(isValidationError(error) && error.code).toBe("INVALID_CREDENTIALS");
  });
});
