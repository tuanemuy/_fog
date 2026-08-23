import { SystemError, SystemErrorCode } from "@repo/core/application/errors";
import type { CredentialRef } from "@repo/core/domain/identity/entity";
import type {
  CredentialLocator,
  CredentialLocatorStore,
} from "@repo/core/domain/identity/ports/credentialLocatorStore";
import type { CredentialKind } from "@repo/core/domain/identity/ports/credentialMappingRepository";
import { CredentialId } from "@repo/core/domain/identity/valueObject";
import { decodeMapping, encodeMapping } from "../crypto/locatorDerivation";

type LocatorRow = Readonly<{
  credential_id: string;
  kind: string;
  hmac: string;
  generation: number;
  bucket_index: number;
  credential_version: number;
  usable_for_login: number;
  label: string;
}>;

const SELECT_COLUMNS =
  "credential_id, kind, hmac, generation, bucket_index, credential_version, usable_for_login, label";

function integrity(message: string, cause?: unknown): SystemError {
  return new SystemError(SystemErrorCode.DataIntegrityError, message, cause);
}

// The routing material is a pseudonymous identifier for the address, so
// neither it nor the mapping string it came from is named in a message
// that may reach a log.
function credentialKindOf(raw: string): CredentialKind {
  if (raw !== "email" && raw !== "sso") {
    throw integrity("Stored credential locator has an unknown kind");
  }
  return raw;
}

function toLocator(row: LocatorRow): CredentialLocator {
  try {
    return {
      credentialId: CredentialId.create(row.credential_id),
      kind: credentialKindOf(row.kind),
      mapping: encodeMapping({
        kind: credentialKindOf(row.kind),
        hmac: row.hmac,
        generation: row.generation,
        bucketIndex: row.bucket_index,
      }),
      credentialVersion: row.credential_version,
      usableForLogin: row.usable_for_login !== 0,
      label: row.label,
    };
  } catch (error) {
    throw integrity("Stored credential locator violates invariants", error);
  }
}

/**
 * Projects the reverse index into the credential summary the `User`
 * aggregate carries.
 *
 * **Deduplicated by `credentialId`, keeping the newest generation.** While
 * the routing key rotates one credential holds a row per generation, and
 * the summary counts credentials, not rows — the same reason the
 * reachability check ignores `generation`.
 */
export function readCredentialRefs(sql: SqlStorage): readonly CredentialRef[] {
  const seen = new Set<string>();
  const refs: CredentialRef[] = [];
  for (const row of sql
    .exec<LocatorRow>(
      `SELECT ${SELECT_COLUMNS} FROM credential_locators
       ORDER BY credential_id ASC, generation DESC`,
    )
    .toArray()) {
    if (seen.has(row.credential_id)) continue;
    seen.add(row.credential_id);
    const locator = toLocator(row);
    refs.push({
      credentialId: locator.credentialId,
      kind: locator.kind,
      label: locator.label,
      usableForLogin: locator.usableForLogin,
    });
  }
  return refs;
}

/**
 * `credential_locators` — the reverse index, and the authority on login
 * reachability.
 *
 * Every method works on all rows of a `credentialId` at once, because the
 * routing key's generation is not part of the credential's identity.
 */
export function createCredentialLocatorStore(
  sql: SqlStorage,
  now: number,
): CredentialLocatorStore {
  return {
    list: () =>
      sql
        .exec<LocatorRow>(
          `SELECT ${SELECT_COLUMNS} FROM credential_locators
           ORDER BY credential_id ASC, generation DESC`,
        )
        .toArray()
        .map(toLocator),

    findByCredentialId: (credentialId) => {
      const row = sql
        .exec<LocatorRow>(
          `SELECT ${SELECT_COLUMNS} FROM credential_locators
           WHERE credential_id = ? ORDER BY generation DESC LIMIT 1`,
          credentialId,
        )
        .toArray()[0];
      return row ? toLocator(row) : null;
    },

    record: (locator) => {
      const derived = decodeMapping(locator.kind, locator.mapping);
      if (derived === null) {
        throw integrity(
          "Credential locator carries unreadable routing material",
        );
      }
      // The greater of the argument and the highest value **any** row of
      // this credential holds, written to every one of those rows: a record
      // that lands after another generation has advanced must not create a
      // row at the stale version, and one that carries a value above the
      // stored maximum must not leave the other generations behind. Either
      // way the generations diverge and `advanceCredentialVersion` stops
      // having one answer to return.
      const highest =
        sql
          .exec<{ highest: number | null }>(
            "SELECT max(credential_version) AS highest FROM credential_locators WHERE credential_id = ?",
            locator.credentialId,
          )
          .toArray()[0]?.highest ?? locator.credentialVersion;
      const credentialVersion = Math.max(locator.credentialVersion, highest);

      sql.exec(
        `INSERT INTO credential_locators (
           credential_id, kind, hmac, generation, bucket_index,
           credential_version, status, usable_for_login, label,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)
         ON CONFLICT (credential_id, generation) DO UPDATE SET
           kind = excluded.kind,
           hmac = excluded.hmac,
           bucket_index = excluded.bucket_index,
           credential_version = excluded.credential_version,
           usable_for_login = excluded.usable_for_login,
           label = excluded.label,
           updated_at = excluded.updated_at`,
        locator.credentialId,
        locator.kind,
        derived.hmac,
        derived.generation,
        derived.bucketIndex,
        credentialVersion,
        locator.usableForLogin ? 1 : 0,
        locator.label,
        now,
        now,
      );

      sql.exec(
        `UPDATE credential_locators
           SET credential_version = ?, updated_at = ?
         WHERE credential_id = ? AND credential_version < ?`,
        credentialVersion,
        now,
        locator.credentialId,
        credentialVersion,
      );
    },

    // One statement for every generation row, reading the value back from
    // the same statement: splitting the advance from the read lets two
    // concurrent callers disagree about what their own advance produced.
    advanceCredentialVersion: (credentialId) => {
      const advanced = sql
        .exec<{ credential_version: number }>(
          `UPDATE credential_locators
           SET credential_version = credential_version + 1, updated_at = ?
           WHERE credential_id = ?
           RETURNING credential_version`,
          now,
          credentialId,
        )
        .toArray();
      if (advanced.length === 0) {
        throw integrity(
          "Cannot advance the version of a credential this Durable Object does not hold",
        );
      }
      return advanced.reduce(
        (highest, row) => Math.max(highest, row.credential_version),
        0,
      );
    },

    deleteByCredentialId: (credentialId) => {
      sql.exec(
        "DELETE FROM credential_locators WHERE credential_id = ?",
        credentialId,
      );
    },
  };
}
