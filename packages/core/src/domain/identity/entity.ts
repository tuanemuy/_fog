import { Version } from "@repo/core/domain/common/version";
import { BusinessRuleError, RehydrationError } from "@repo/core/domain/error";
import { IdentityErrorCode } from "./errorCode";
import type { CredentialKind } from "./ports/credentialMappingRepository";
import { CredentialId, TrashRetentionDays, UserId } from "./valueObject";

/**
 * The non-PII summary of one held credential.
 *
 * The three values that may be rendered on the settings screen are
 * `credentialId` / `kind` / `label`; `usableForLogin` is a capability flag
 * rather than an identifier. Neither the address nor the SSO subject is
 * here — both live on the Identity Directory side, encrypted.
 */
export type CredentialRef = Readonly<{
  credentialId: CredentialId;
  kind: CredentialKind;
  /**
   * Provider name for `kind: "sso"`, the empty string for `kind: "email"`.
   *
   * Limit: that pairing is a convention, checked neither by the type nor at
   * runtime — `reconstruct` passes the stored value through untouched.
   */
  label: string;
  /**
   * Whether this element is a login method on its own. `kind: "email"` is
   * true only while the directory side holds a verifier. The authority is
   * that side — this is a copy of its answer.
   *
   * Limit: "`kind: "sso"` is always true" is a convention of that side,
   * checked neither by the type nor at runtime here.
   */
  usableForLogin: boolean;
}>;

/**
 * The per-user settings half of the account.
 *
 * **No discriminated union over an auth method.** One user holds several
 * credentials at once, so authentication material is a set, and the set is
 * a projection of `CredentialLocatorStore` rather than a column of its own.
 *
 * **Neither the address nor any verifier is a field.** The canonical email
 * is held encrypted by the Identity Directory and decrypted one row at a
 * time for the owner's own settings screen.
 */
export type User = Readonly<{
  id: UserId;
  credentials: readonly CredentialRef[];
  trashRetentionDays: TrashRetentionDays;
  version: Version;
  createdAt: Date;
  updatedAt: Date;
}>;

// Only elements that are `usableForLogin` count: an SSO-only account holds an
// email element that reserves the address without being a login method.
//
// Limit: the fold to distinct `credentialId`s is not observable here — against
// `size === 0` it answers exactly as counting elements would. It starts to
// matter where the question is `count > 1`, on the removal path, which has no
// shipped caller yet.
function assertHasLoginMethod(credentials: readonly CredentialRef[]): void {
  const loginMethods = new Set(
    credentials
      .filter((credential) => credential.usableForLogin)
      .map((credential) => credential.credentialId),
  );
  if (loginMethods.size === 0) {
    throw new BusinessRuleError(
      IdentityErrorCode.LoginMethodRequired,
      "A user holds at least one credential usable for login",
    );
  }
}

function registerWithPassword(
  params: { id: string; credential: CredentialRef },
  now: Date,
): User {
  assertHasLoginMethod([params.credential]);
  return {
    id: UserId.create(params.id),
    credentials: [params.credential],
    trashRetentionDays: TrashRetentionDays.default(),
    version: Version.initial(),
    createdAt: now,
    updatedAt: now,
  };
}

// Two elements on the normal path: the SSO subject, and an email element
// that reserves the address across auth methods without being a login
// method itself (`usableForLogin: false`).
function registerWithSso(
  params: { id: string; credentials: readonly CredentialRef[] },
  now: Date,
): User {
  assertHasLoginMethod(params.credentials);
  return {
    id: UserId.create(params.id),
    credentials: [...params.credentials],
    trashRetentionDays: TrashRetentionDays.default(),
    version: Version.initial(),
    createdAt: now,
    updatedAt: now,
  };
}

function changeTrashRetentionDays(
  user: User,
  retentionDays: TrashRetentionDays,
  now: Date,
): User {
  // Re-submitting the current value is not an error (the spec's test cases
  // require it to succeed), but it is not a change either: bumping the
  // version would make a settings screen that re-posts its form fight
  // concurrent writers over OCC. The caller detects the no-op by identity
  // (`result === user`) before deciding whether to `save`.
  if (retentionDays === user.trashRetentionDays) {
    return user;
  }
  return {
    ...user,
    trashRetentionDays: retentionDays,
    version: Version.next(user.version),
    updatedAt: now,
  };
}

// Loose-typed because adapters feed untrusted persistence rows; each field
// is re-validated through its value object inside `reconstruct`.
type ReconstructInput = Readonly<{
  id: string;
  credentials: readonly Readonly<{
    credentialId: string;
    kind: string;
    label: string;
    usableForLogin: boolean;
  }>[];
  trashRetentionDays: number;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}>;

export const User = {
  registerWithPassword,

  registerWithSso,

  changeTrashRetentionDays,

  /**
   * Rebuilds a stored `User`.
   *
   * Value objects throw `BusinessRuleError` to mean "fresh input is
   * invalid". The same failure on a stored row means something else —
   * persisted data has drifted from the schema — so everything here is
   * wrapped in `RehydrationError`, which adapters translate to
   * `SystemError(DataIntegrityError)`.
   *
   * **Limit: the "at least one login method" invariant is not checked
   * here, and that is deliberate.** The registration saga writes the
   * settings row in its second phase and the first locator row in its
   * fourth, so a user with an empty credential set is a legitimate
   * intermediate state of a saga that is still running. Enforcing the
   * invariant on read would turn that window into a system error. The
   * factories above enforce it on the paths that create a user.
   */
  reconstruct: (input: ReconstructInput): User => {
    try {
      return {
        id: UserId.create(input.id),
        credentials: input.credentials.map((credential) => ({
          credentialId: CredentialId.create(credential.credentialId),
          kind: credentialKind(credential.kind),
          label: credential.label,
          usableForLogin: credential.usableForLogin,
        })),
        trashRetentionDays: TrashRetentionDays.create(input.trashRetentionDays),
        version: Version.create(input.version),
        createdAt: input.createdAt,
        updatedAt: input.updatedAt,
      };
    } catch (error) {
      throw new RehydrationError(
        `Failed to rehydrate User (id=${input.id})`,
        error,
      );
    }
  },
};

// Inside `reconstruct` only: the bare `Error` is wrapped in
// `RehydrationError` there, and a caller reaching this from anywhere else
// would carry an unclassified error out to the transport boundary.
function credentialKind(raw: string): CredentialKind {
  if (raw !== "email" && raw !== "sso") {
    throw new Error(`Unknown credential kind: ${raw}`);
  }
  return raw;
}
