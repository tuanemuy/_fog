import { codePointLength } from "@repo/core/domain/common/text";
import { BusinessRuleError } from "@repo/core/domain/error";
import { IdentityErrorCode } from "./errorCode";

const EMAIL_MAX_LENGTH = 320;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;
const CLIENT_NAME_MAX_LENGTH = 100;
const DEFAULT_TRASH_RETENTION_DAYS = 30;

declare const userIdBrand: unique symbol;
declare const credentialIdBrand: unique symbol;
declare const emailBrand: unique symbol;
declare const plainPasswordBrand: unique symbol;
declare const passwordHashBrand: unique symbol;
declare const aiClientConnectionIdBrand: unique symbol;
declare const clientNameBrand: unique symbol;
declare const trashRetentionDaysBrand: unique symbol;

export type UserId = string & { readonly [userIdBrand]: true };

// The domain treats ids as opaque, non-empty strings. Id format (UUIDv7
// here) belongs to `IdGenerator` and is verified by storage adapters on
// rehydration, so the generator stays swappable.
export const UserId = {
  create: (raw: string): UserId => {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      throw new BusinessRuleError(
        IdentityErrorCode.InvalidUserId,
        "Invalid user id",
      );
    }
    return trimmed as UserId;
  },
};

/**
 * Identity of a credential, stable across storage formats and key
 * generations.
 *
 * That stability is the whole point: the mapping row is keyed by
 * `(kind, hmac)`, which moves when the routing key rotates, and the
 * ciphertext of the canonical value moves when the encryption key
 * rotates. Anything that has to keep naming the *same* credential across
 * those events — the reachability check at login, unlinking, a reset
 * token's target — names it by this value instead.
 *
 * Minted by `IdGenerator`, never derived from the address or from a key,
 * and safe to render on the settings screen: it is not PII.
 */
export type CredentialId = string & { readonly [credentialIdBrand]: true };

export const CredentialId = {
  create: (raw: string): CredentialId => {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      throw new BusinessRuleError(
        IdentityErrorCode.InvalidCredentialId,
        "Invalid credential id",
      );
    }
    return trimmed as CredentialId;
  },
};

/**
 * A canonicalised email address.
 *
 * This factory is the single source of canonicalisation: the value it
 * returns is what the credential mapping is keyed by, so two spellings of
 * the same mailbox that canonicalise apart become two separate
 * credentials — a second account for one person, and a login that fails
 * after the spelling changes.
 *
 * The local part is lowercased but never Unicode-normalised: it is opaque
 * octets to the receiving MTA, and folding full-width or ligature forms
 * would redirect mail to a different mailbox. Non-ASCII local parts are
 * rejected outright rather than guessed at (SMTPUTF8 is not supported).
 * The domain part is NFKC-normalised, lowercased and converted to
 * punycode, since it is case- and IDNA-insensitive by definition. Only
 * then is a single trailing dot (the FQDN spelling of the root) folded
 * away; what is left may not end in another dot, because an empty label is
 * not a domain and folding it would merge two distinct addresses onto one
 * canonical value.
 */
export type Email = string & { readonly [emailBrand]: true };

// Deliberately structural (`local@domain`, no whitespace) rather than a
// full RFC 5322 grammar: the authoritative check on an address is whether
// mail to it is delivered, and an over-strict pattern rejects valid
// addresses.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+$/;

function hasNonAscii(value: string): boolean {
  for (const char of value) {
    const codePoint = char.codePointAt(0);
    if (codePoint !== undefined && codePoint >= 0x80) return true;
  }
  return false;
}

function invalidEmail(): never {
  throw new BusinessRuleError(
    IdentityErrorCode.InvalidEmail,
    "Invalid email address",
  );
}

// Runs after the punycode conversion, which is the only position that
// catches every spelling of the root: UTS46 maps all four IDNA label
// separators (`.` `．` `。` `｡`) onto `.`, while NFKC folds only `．`. Placed
// before it, `example.com。` would keep a trailing dot and canonicalise
// apart from `example.com` — and apart from its own output.
function stripRootDot(domain: string): string {
  if (!domain.endsWith(".")) return domain;
  const stripped = domain.slice(0, -1);
  if (stripped.length === 0 || stripped.endsWith(".")) return invalidEmail();
  return stripped;
}

function toAsciiDomain(domain: string): string {
  if (!hasNonAscii(domain)) return domain;
  let url: URL;
  try {
    url = new URL(`http://${domain}`);
  } catch {
    return invalidEmail();
  }
  // The parser silently absorbs a port, path, query or userinfo into parts
  // `hostname` drops. Two distinct addresses would then collapse onto one
  // canonical value, so demand that the host was all there was to parse.
  if (url.href !== `http://${url.hostname}/`) return invalidEmail();
  return url.hostname;
}

export const Email = {
  create: (raw: string): Email => {
    const trimmed = raw.trim();
    if (codePointLength(trimmed) > EMAIL_MAX_LENGTH) {
      throw new BusinessRuleError(
        IdentityErrorCode.InvalidEmail,
        `Email exceeds maximum length (${EMAIL_MAX_LENGTH})`,
      );
    }
    if (!EMAIL_PATTERN.test(trimmed)) return invalidEmail();

    const separator = trimmed.lastIndexOf("@");
    const local = trimmed.slice(0, separator);
    const domain = trimmed.slice(separator + 1);

    if (hasNonAscii(local)) return invalidEmail();

    const canonical = `${local.toLowerCase()}@${stripRootDot(
      toAsciiDomain(domain.normalize("NFKC").toLowerCase()),
    )}`;

    // Punycode can lengthen the address, so the RFC 5321 path limit is
    // checked again on the value that is actually stored.
    if (codePointLength(canonical) > EMAIL_MAX_LENGTH) {
      throw new BusinessRuleError(
        IdentityErrorCode.InvalidEmail,
        `Email exceeds maximum length (${EMAIL_MAX_LENGTH})`,
      );
    }
    return canonical as Email;
  },
};

/**
 * A password as typed by the user, before hashing.
 *
 * Never log, never put in an event payload, never persist: the only stored
 * verification material is the digest in
 * `credential_mappings.password_verifier`, and the only port that accepts this
 * type is `PasswordHasher` — what comes back out of it is a `PasswordHash`.
 * Being a branded `string` (the convention every identity VO follows) there is
 * no `toString` / `toJSON` to override, so this rule is held by tests and
 * review rather than by the type.
 *
 * Not trimmed: leading / trailing whitespace is part of what the user typed
 * and must survive to `PasswordHasher.hash` verbatim.
 */
export type PlainPassword = string & { readonly [plainPasswordBrand]: true };

export const PlainPassword = {
  create: (raw: string): PlainPassword => {
    const length = codePointLength(raw);
    if (length < PASSWORD_MIN_LENGTH || length > PASSWORD_MAX_LENGTH) {
      throw new BusinessRuleError(
        IdentityErrorCode.PasswordTooWeak,
        `Password must be between ${PASSWORD_MIN_LENGTH} and ${PASSWORD_MAX_LENGTH} characters`,
      );
    }
    return raw as PlainPassword;
  },
};

/**
 * Hashed password. The algorithm and its encoding are owned by the
 * `PasswordHasher` adapter; the domain holds an opaque non-empty string and
 * never compares it directly — comparison goes through
 * `PasswordHasher.verify` so it stays timing-safe.
 */
export type PasswordHash = string & { readonly [passwordHashBrand]: true };

export const PasswordHash = {
  create: (raw: string): PasswordHash => {
    if (raw.length === 0) {
      throw new BusinessRuleError(
        IdentityErrorCode.InvalidPasswordHash,
        "Password hash cannot be empty",
      );
    }
    return raw as PasswordHash;
  },
};

export type SsoProvider = "google" | "apple";

export const SsoProvider = {
  create: (raw: string): SsoProvider => {
    if (raw !== "google" && raw !== "apple") {
      throw new BusinessRuleError(
        IdentityErrorCode.UnsupportedSsoProvider,
        `Unsupported SSO provider: ${raw}`,
      );
    }
    return raw;
  },
};

export type AiClientConnectionId = string & {
  readonly [aiClientConnectionIdBrand]: true;
};

export const AiClientConnectionId = {
  create: (raw: string): AiClientConnectionId => {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      throw new BusinessRuleError(
        IdentityErrorCode.InvalidAiClientConnectionId,
        "Invalid AI client connection id",
      );
    }
    return trimmed as AiClientConnectionId;
  },
};

export type ClientName = string & { readonly [clientNameBrand]: true };

export const ClientName = {
  create: (raw: string): ClientName => {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      throw new BusinessRuleError(
        IdentityErrorCode.InvalidClientName,
        "Client name cannot be empty",
      );
    }
    if (codePointLength(trimmed) > CLIENT_NAME_MAX_LENGTH) {
      throw new BusinessRuleError(
        IdentityErrorCode.InvalidClientName,
        `Client name exceeds maximum length (${CLIENT_NAME_MAX_LENGTH})`,
      );
    }
    return trimmed as ClientName;
  },
};

/**
 * Days a soft-deleted item is kept before hard deletion. Defined here and
 * only here — the trash domain reads it from identity rather than
 * re-declaring the concept (dependency runs trash → identity).
 */
export type TrashRetentionDays = number & {
  readonly [trashRetentionDaysBrand]: true;
};

export const TrashRetentionDays = {
  create: (raw: number): TrashRetentionDays => {
    if (!Number.isInteger(raw) || raw < 1) {
      throw new BusinessRuleError(
        IdentityErrorCode.InvalidTrashRetentionDays,
        `Trash retention days must be an integer >= 1: ${raw}`,
      );
    }
    return raw as TrashRetentionDays;
  },
  default: (): TrashRetentionDays =>
    DEFAULT_TRASH_RETENTION_DAYS as TrashRetentionDays,
};

export type UserActor = Readonly<{
  kind: "user";
  userId: UserId;
}>;

export type AiClientActor = Readonly<{
  kind: "aiClient";
  userId: UserId;
  connectionId: AiClientConnectionId;
  clientName: ClientName;
}>;

/**
 * Who performed an operation. Cross-cutting: every domain that records
 * revisions stores one, and identity is the single place it is defined.
 *
 * `AiClientActor` carries `clientName` as a snapshot so revision history can
 * render "which AI" without re-reading the connection — the record stays
 * truthful after the connection is revoked or renamed.
 */
export type Actor = UserActor | AiClientActor;

export const Actor = {
  user: (userId: UserId): UserActor => ({ kind: "user", userId }),
  aiClient: (
    userId: UserId,
    connectionId: AiClientConnectionId,
    clientName: ClientName,
  ): AiClientActor => ({ kind: "aiClient", userId, connectionId, clientName }),
};
