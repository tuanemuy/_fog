import type {
  ExpectedVersion,
  Versioned,
} from "@repo/core/domain/common/transactionalRepository";
import type { User } from "../entity";

/**
 * The per-user settings half of what used to be one `UserRepository`.
 *
 * The credential half went to the Identity Directory when the physical
 * boundary split; what stays here is the `User` a single Durable Object
 * owns — the credential summary, the trash retention setting, and the OCC
 * version.
 *
 * **No `findById`.** There is no id to pass: the `userId` was consumed
 * selecting this Durable Object, and only one user's settings exist
 * inside it. Leaving the method in place would leave a signature that
 * reads as though another user's row could be asked for.
 *
 * Follows the same OCC convention as `TransactionalRepository` without
 * extending it — accounts are never `delete`d, and the base contract
 * mandates it. **`save` conditions on the version alone**: the table is
 * single-row, so there is no id predicate to add.
 *
 * Every method is synchronous.
 *
 * Errors:
 * - `save` with a stale token → `ConflictError("OPTIMISTIC_LOCK_FAILURE")`
 * - a stored row that cannot be rehydrated → `SystemError(DataIntegrityError)`
 * - driver failure → `SystemError(DatabaseError)`
 *
 * **Uniqueness of an address or an SSO subject is not decided here.** The
 * authority is the reservation taken on the Identity Directory side.
 */
export interface UserSettingsRepository {
  insert(user: User): void;
  save(user: User, expectedVersion: ExpectedVersion<User>): void;

  /** This Durable Object's `User`. `null` before initialisation. */
  find(): Versioned<User> | null;
}
