import type {
  IdentityDirectoryJobKind,
  JobKind,
  UserDataJobKind,
} from "@repo/core/application/delivery/types";
import type {
  CommonUnitOfWorkContext,
  EnqueueJobInput,
  IdentityDirectoryUnitOfWorkContext,
  UnitOfWorkProvider,
  UserDataUnitOfWorkContext,
} from "@repo/core/application/execution/unitOfWork";
import type { Clock } from "@repo/core/application/ports/clock";
import type { IdGenerator } from "@repo/core/application/ports/idGenerator";
import { type DomainEvent, EventId } from "@repo/core/domain/common/event";
import type { PasswordResetRequestedEvent } from "@repo/core/domain/identity/passwordResetRequested";
import { createAccountStore } from "./stores/accountStore";
import { createCredentialLocatorStore } from "./stores/credentialLocatorStore";
import {
  createCredentialAttemptRecorder,
  createCredentialMappingReader,
  createCredentialMappingWriter,
} from "./stores/credentialMappingStore";
import { createDocumentRepository } from "./stores/documentRepository";
import { writeEnqueuedJob } from "./stores/jobWriter";
import { createMemoRepository } from "./stores/memoRepository";
import {
  writeRecordedOperation,
  writeUpdatedOperation,
} from "./stores/operationsStore";
import { writeEnqueuedEvents } from "./stores/outboxWriter";
import { createTopicRepository } from "./stores/topicRepository";
import { createUserSettingsRepository } from "./stores/userSettingsRepository";

/**
 * The Durable Object implementation of the canonical unit of work.
 *
 * `run` wraps `ctx.storage.transactionSync`, so the business write, any
 * FTS5 projection and the rows appended by `enqueueJob` / `enqueueEvent`
 * land in one transaction and a rollback unwinds all of them together.
 * The callback is synchronous by type, which is what makes that true: a
 * single `await` inside would break the transaction's atomicity.
 *
 * Re-arming the Alarm is **not** done here. `setAlarm()` is asynchronous
 * and cannot be issued from inside `transactionSync`, so the provider
 * only records that runnable rows were added; the DO base class reads
 * that through `takeRearmRequest()` once `run` has returned, and it is
 * the single place the re-arm is issued.
 */
abstract class DurableObjectUnitOfWorkProvider<TCtx>
  implements UnitOfWorkProvider<TCtx>
{
  private rearmRequested = false;

  constructor(
    protected readonly storage: DurableObjectStorage,
    protected readonly clock: Clock,
    protected readonly idGenerator: IdGenerator,
  ) {}

  run<T>(fn: (ctx: TCtx) => T extends Promise<unknown> ? never : T): T {
    this.rearmRequested = false;
    try {
      return this.storage.transactionSync(() => fn(this.createContext()) as T);
    } catch (error) {
      // The transaction rolled back, so the rows the callback registered
      // do not exist. Clearing the flag here is what keeps a failed unit
      // of work from arming an Alarm for work that was never written.
      this.rearmRequested = false;
      throw error;
    }
  }

  takeRearmRequest(): boolean {
    const requested = this.rearmRequested;
    this.rearmRequested = false;
    return requested;
  }

  /**
   * Raised by both registration points unconditionally, including on the
   * paths where convergence writes nothing. The re-arm recomputes the
   * four-way minimum from both tables, so an unnecessary one costs a
   * recomputation and never moves an existing wake-up later — whereas a
   * missed one leaves a runnable row that nobody wakes for.
   */
  protected requestRearm(): void {
    this.rearmRequested = true;
  }

  protected commonContext<
    TKind extends JobKind,
    TEvent extends DomainEvent = never,
  >(): CommonUnitOfWorkContext<TKind, TEvent> {
    const sql = this.storage.sql;
    return {
      enqueueJob: (input: EnqueueJobInput<TKind>) => {
        writeEnqueuedJob(sql, input);
        this.requestRearm();
      },
      enqueueEvent: (drafts) => {
        if (drafts.length === 0) return;
        writeEnqueuedEvents(
          sql,
          drafts,
          () => EventId.create(this.idGenerator.next()),
          this.clock.now().getTime(),
        );
        this.requestRearm();
      },
    };
  }

  protected abstract createContext(): TCtx;
}

export class UserDataUnitOfWorkProvider extends DurableObjectUnitOfWorkProvider<UserDataUnitOfWorkContext> {
  protected override createContext(): UserDataUnitOfWorkContext {
    const sql = this.storage.sql;
    // One reading of the clock per unit of work, shared by every store on
    // the context: rows written in one transaction that disagree about
    // when they were written would make `updated_at` useless as a way of
    // telling which write produced them.
    const now = this.clock.now().getTime();
    return {
      ...this.commonContext<UserDataJobKind>(),
      userSettingsRepository: createUserSettingsRepository(sql, now),
      memoRepository: createMemoRepository(sql),
      topicRepository: createTopicRepository(sql),
      documentRepository: createDocumentRepository(sql),
      accountStore: createAccountStore(sql, now),
      credentialLocatorStore: createCredentialLocatorStore(sql, now),
      recordOperation: (input) => writeRecordedOperation(sql, input, now),
      updateOperation: (input) => writeUpdatedOperation(sql, input),
    };
  }
}

export class IdentityDirectoryUnitOfWorkProvider extends DurableObjectUnitOfWorkProvider<IdentityDirectoryUnitOfWorkContext> {
  protected override createContext(): IdentityDirectoryUnitOfWorkContext {
    const sql = this.storage.sql;
    const now = this.clock.now().getTime();
    return {
      ...this.commonContext<
        IdentityDirectoryJobKind,
        PasswordResetRequestedEvent
      >(),
      credentialMappingReader: createCredentialMappingReader(sql),
      credentialMappingWriter: createCredentialMappingWriter(sql, now),
      credentialAttemptRecorder: createCredentialAttemptRecorder(sql, now),
    };
  }
}
