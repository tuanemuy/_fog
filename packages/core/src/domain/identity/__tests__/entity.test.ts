import {
  isBusinessRuleError,
  isRehydrationError,
} from "@repo/core/domain/error";
import { describe, expect, it } from "vitest";
import { type CredentialRef, User } from "../entity";
import { IdentityErrorCode } from "../errorCode";
import { CredentialId, TrashRetentionDays } from "../valueObject";

const NOW = new Date("2026-01-01T00:00:00.000Z");
const LATER = new Date("2026-02-02T03:04:05.000Z");
const ID = "01950000-0000-7000-8000-000000000001";
const CREDENTIAL_ID = "01950000-0000-7000-8000-0000000000c1";
const SSO_CREDENTIAL_ID = "01950000-0000-7000-8000-0000000000c2";

const emailCredential: CredentialRef = {
  credentialId: CredentialId.create(CREDENTIAL_ID),
  kind: "email",
  label: "",
  usableForLogin: true,
};

const ssoCredential: CredentialRef = {
  credentialId: CredentialId.create(SSO_CREDENTIAL_ID),
  kind: "sso",
  label: "google",
  usableForLogin: true,
};

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    if (isBusinessRuleError(error)) return error.code;
    throw error;
  }
  throw new Error("expected the factory to throw");
}

describe("User.registerWithPassword", () => {
  it("starts at version 0 with both timestamps at `now`, the default retention and one credential", () => {
    const entity = User.registerWithPassword(
      { id: ID, credential: emailCredential },
      NOW,
    );

    expect(entity).toEqual({
      id: ID,
      credentials: [emailCredential],
      trashRetentionDays: 30,
      version: 0,
      createdAt: NOW,
      updatedAt: NOW,
    });
  });

  it("rejects an empty id through the value object", () => {
    expect(() =>
      User.registerWithPassword({ id: "  ", credential: emailCredential }, NOW),
    ).toThrow();
  });

  it("rejects a credential that is not a login method", () => {
    expect(
      codeOf(() =>
        User.registerWithPassword(
          { id: ID, credential: { ...emailCredential, usableForLogin: false } },
          NOW,
        ),
      ),
    ).toBe(IdentityErrorCode.LoginMethodRequired);
  });
});

describe("User.registerWithSso", () => {
  // Two elements on the normal path: the SSO subject, and an email
  // element that reserves the address across auth methods without being a
  // login method itself.
  it("keeps every credential it was handed", () => {
    const entity = User.registerWithSso(
      {
        id: ID,
        credentials: [
          ssoCredential,
          { ...emailCredential, usableForLogin: false },
        ],
      },
      NOW,
    );

    expect(entity.credentials).toEqual([
      ssoCredential,
      { ...emailCredential, usableForLogin: false },
    ]);
    expect(entity.version).toBe(0);
  });

  it("rejects an account with no credential at all", () => {
    expect(
      codeOf(() => User.registerWithSso({ id: ID, credentials: [] }, NOW)),
    ).toBe(IdentityErrorCode.LoginMethodRequired);
  });

  // The email element reserves the address across auth methods; it is not a
  // login method, so a set holding only it leaves the account unreachable.
  it("rejects a credential set whose only element is not a login method", () => {
    expect(
      codeOf(() =>
        User.registerWithSso(
          {
            id: ID,
            credentials: [{ ...emailCredential, usableForLogin: false }],
          },
          NOW,
        ),
      ),
    ).toBe(IdentityErrorCode.LoginMethodRequired);
  });

  it("leaves elements that are not usable for login uncounted, however many there are", () => {
    expect(
      codeOf(() =>
        User.registerWithSso(
          {
            id: ID,
            credentials: [
              { ...emailCredential, usableForLogin: false },
              { ...ssoCredential, usableForLogin: false },
            ],
          },
          NOW,
        ),
      ),
    ).toBe(IdentityErrorCode.LoginMethodRequired);

    expect(() =>
      User.registerWithSso(
        {
          id: ID,
          credentials: [
            ssoCredential,
            { ...emailCredential, usableForLogin: false },
          ],
        },
        NOW,
      ),
    ).not.toThrow();
  });
});

describe("User.changeTrashRetentionDays", () => {
  const user = User.registerWithPassword(
    { id: ID, credential: emailCredential },
    NOW,
  );

  it("bumps the version and moves updatedAt", () => {
    const entity = User.changeTrashRetentionDays(
      user,
      TrashRetentionDays.create(1),
      LATER,
    );

    expect(entity.trashRetentionDays).toBe(1);
    expect(entity.version).toBe(1);
    expect(entity.updatedAt).toBe(LATER);
  });

  it("is a no-op when the value is unchanged", () => {
    const entity = User.changeTrashRetentionDays(
      user,
      TrashRetentionDays.create(30),
      LATER,
    );

    expect(entity).toBe(user);
    expect(entity.version).toBe(0);
  });
});

describe("User.reconstruct", () => {
  const row = {
    id: ID,
    credentials: [
      {
        credentialId: CREDENTIAL_ID,
        kind: "email",
        label: "",
        usableForLogin: true,
      },
    ],
    trashRetentionDays: 30,
    version: 3,
    createdAt: NOW,
    updatedAt: LATER,
  };

  it("rehydrates a stored row", () => {
    expect(User.reconstruct(row)).toEqual({
      id: ID,
      credentials: [emailCredential],
      trashRetentionDays: 30,
      version: 3,
      createdAt: NOW,
      updatedAt: LATER,
    });
  });

  // The registration saga writes the settings row in its second phase and
  // the first locator row in its fourth, so a user with no credentials is
  // a legitimate intermediate state of a saga still in flight. Reading it
  // back must not raise.
  it("accepts a row with no credential yet", () => {
    expect(User.reconstruct({ ...row, credentials: [] }).credentials).toEqual(
      [],
    );
  });

  it.each([
    ["empty id", { ...row, id: "" }],
    ["retention below 1", { ...row, trashRetentionDays: 0 }],
    ["negative version", { ...row, version: -1 }],
    [
      "credential with an empty id",
      { ...row, credentials: [{ ...row.credentials[0], credentialId: " " }] },
    ],
    [
      "credential of an unknown kind",
      { ...row, credentials: [{ ...row.credentials[0], kind: "magic-link" }] },
    ],
  ])("wraps an inconsistent row in RehydrationError: %s", (_label, input) => {
    let caught: unknown;
    try {
      User.reconstruct(input as Parameters<typeof User.reconstruct>[0]);
    } catch (error) {
      caught = error;
    }
    expect(isRehydrationError(caught)).toBe(true);
  });

  it("preserves the original value-object failure as the cause", () => {
    let caught: unknown;
    try {
      User.reconstruct({ ...row, trashRetentionDays: 0 });
    } catch (error) {
      caught = error;
    }
    expect(isRehydrationError(caught) && caught.cause).toBeDefined();
  });
});
