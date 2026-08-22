import type {
  RpcEnvelope,
  SendMailMaterials,
} from "@repo/core/application/delivery/types";
import { SystemError, SystemErrorCode } from "@repo/core/application/errors";
import type { IdentityDirectoryUnitOfWorkContext } from "@repo/core/application/execution/unitOfWork";
import { SystemClock } from "@repo/core/application/ports/clock";
import { UuidV7Generator } from "@repo/core/application/ports/idGenerator";
import { ConsoleLogger } from "@repo/core/application/ports/logger";
import type { PasswordResetRequestedPayload } from "@repo/core/domain/identity/passwordResetRequested";
import {
  AsyncWorkDurableObject,
  type StateWorkerEnv,
} from "./durableObjectBase";
import {
  deriveProviderIdempotencyKey,
  EmptyResetMailMaterialSource,
  type ResetMailMaterialSource,
} from "./resetMailMaterials";
import { IDENTITY_DIRECTORY_MIGRATION_PLAN } from "./schema/identityDirectory";
import { IdentityDirectoryUnitOfWorkProvider } from "./unitOfWork";

const NOTHING_TO_SEND: SendMailMaterials = { kind: "nothing-to-send" };

/** 128 bits, hex-encoded by `newOwnerToken`. */
const OWNER_TOKEN_MIN_LENGTH = 32;

type OutboxGuardRow = Readonly<{
  status: string;
  owner_token: string | null;
  payload: string;
}>;

/**
 * One bucket of the Identity Directory.
 *
 * **`allowInitialize` is `true`, unconditionally.** The restriction on
 * the initialisation branch applies to the User Data DO alone, because
 * the restriction is needed only where the name space is derived from
 * user input and unbounded. Bucket names are `dir:g{n}:b{m}` with the
 * number bounded by the keyring's bucket count, and the first reservation
 * or the first window claim initialising a bucket is the normal case —
 * restricting it would leave every bucket uninitialised and make both
 * registration and password reset impossible.
 */
export class IdentityDirectoryDurableObject extends AsyncWorkDurableObject<IdentityDirectoryUnitOfWorkContext> {
  /**
   * Swapped for the real source when the reset tables land (#12). Not on
   * the RPC surface — it is an internal seam.
   */
  protected materialSource: ResetMailMaterialSource =
    EmptyResetMailMaterialSource;

  constructor(ctx: DurableObjectState, env: StateWorkerEnv) {
    super(ctx, env, {
      plan: IDENTITY_DIRECTORY_MIGRATION_PLAN,
      allowInitialize: true,
      clock: SystemClock,
      idGenerator: UuidV7Generator,
      logger: ConsoleLogger,
    });
  }

  protected override createUnitOfWorkProvider(): IdentityDirectoryUnitOfWorkProvider {
    return new IdentityDirectoryUnitOfWorkProvider(
      this.ctx.storage,
      this.config.clock,
      this.config.idGenerator,
    );
  }

  /**
   * Read at the head of the send-materials entry, before the row and the
   * material are looked at.
   *
   * A missing secret is a deployment fault rather than a "there was
   * nothing to send" answer, so it is not folded into the empty branch.
   * Deciding it any later would make the *kind* of the response depend on
   * whether an address is registered, which is the enumeration oracle the
   * single empty branch exists to prevent.
   */
  private requireDerivationKey(): string {
    const derivationKey = this.env.PROVIDER_IDEMPOTENCY_KEY;
    if (derivationKey === undefined || derivationKey.length === 0) {
      throw new SystemError(
        SystemErrorCode.ConfigurationError,
        "PROVIDER_IDEMPOTENCY_KEY is not configured for this Durable Object",
      );
    }
    return derivationKey;
  }

  /**
   * The send-materials RPC.
   *
   * **Two arguments and that is all of them** — `event.id` and
   * `owner_token`. `tokenId` is read by the DO from the row's own
   * payload, so it is not an argument. The consumer builds no message
   * content itself: resolving the recipient, checking the token is alive,
   * judging supersession and deriving the idempotency key all happen
   * here.
   *
   * **The guard is three conditions and `status` is not among them.**
   * (1) the row exists, (2) it is not `quarantined`, (3) the supplied
   * `owner_token` matches the row's. Conditioning on
   * `status = 'publishing'` would kill the entire normal path: the
   * consumer calls this *after* the relay has moved the row to
   * `published`. Suppressing a double send is the idempotency key's job,
   * not `status`'s.
   *
   * A row whose `owner_token` is `NULL` mismatches whatever is supplied.
   * That state is common and normal — from the `enqueueEvent` INSERT
   * until the first claim, and from a sub-ceiling failure until the next
   * claim — and treating `null === null` as a match would mean "knowing
   * `event.id` is enough to pull the reset materials", while `event.id`
   * travels out through the Queue and the DLQ. A missing, empty or
   * shorter-than-128-bit argument is likewise a mismatch, decided before
   * any comparison.
   *
   * Every rejection returns the same empty `nothing-to-send`. The three
   * conditions are necessary for `send`, not sufficient: the material
   * source still has to have live material.
   */
  async getResetMailMaterials(
    eventId: string,
    ownerToken: string,
  ): Promise<RpcEnvelope<SendMailMaterials>> {
    return this.envelope(async () => {
      await this.enterRpc();
      const derivationKey = this.requireDerivationKey();

      if (
        typeof eventId !== "string" ||
        eventId.length === 0 ||
        typeof ownerToken !== "string" ||
        ownerToken.length < OWNER_TOKEN_MIN_LENGTH
      ) {
        return NOTHING_TO_SEND;
      }

      const row = this.ctx.storage.sql
        .exec<OutboxGuardRow>(
          "SELECT status, owner_token, payload FROM outbox_events WHERE id = ?",
          eventId,
        )
        .toArray()[0];

      if (!row) return NOTHING_TO_SEND;
      if (row.status === "quarantined") return NOTHING_TO_SEND;
      if (row.owner_token === null) return NOTHING_TO_SEND;
      if (!constantTimeEquals(row.owner_token, ownerToken)) {
        return NOTHING_TO_SEND;
      }

      const tokenId = readTokenId(row.payload);
      if (tokenId === null) return NOTHING_TO_SEND;

      const material = this.materialSource.resolve(tokenId);
      if (material === null) return NOTHING_TO_SEND;

      return {
        kind: "send",
        to: material.to,
        resetToken: material.resetToken,
        providerIdempotencyKey: await deriveProviderIdempotencyKey(
          derivationKey,
          eventId,
        ),
      } satisfies SendMailMaterials;
    });
  }
}

// The key is taken from the domain payload type rather than written as a
// literal, so renaming the field there fails to compile here instead of
// silently turning every `send` into `nothing-to-send`.
const TOKEN_ID_KEY = "tokenId" satisfies keyof PasswordResetRequestedPayload;

function readTokenId(payload: string): string | null {
  // A payload that does not parse collapses into the same empty branch as
  // every other rejection. `enqueueEvent` is the only writer, so the
  // normal path cannot produce one — but letting it throw would make the
  // *kind* of the response depend on the shape of a stored payload, and a
  // consumer would burn its Queue retries into the DLQ over a row that
  // can never yield a send.
  const parsed: unknown = parseJson(payload);
  if (parsed === null || typeof parsed !== "object") return null;
  const tokenId = (parsed as Record<string, unknown>)[TOKEN_ID_KEY];
  return typeof tokenId === "string" && tokenId.length > 0 ? tokenId : null;
}

function parseJson(payload: string): unknown {
  try {
    return JSON.parse(payload) as unknown;
  } catch {
    return null;
  }
}

// The comparison decides whether a bearer credential matches, so it does
// not short-circuit on the first differing byte.
function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
