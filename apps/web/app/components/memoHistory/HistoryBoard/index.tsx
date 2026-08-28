"use client";

import type { DiffMemoRevisionsOutput } from "@repo/core/application/memo/diffMemoRevisions";
import type { RevisionSummaryView } from "@repo/core/application/memo/view";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  type DiffLine,
  diffLines,
  hasDifference,
} from "@/components/memoHistory/diff";
import {
  actorLabel,
  revisionLabel,
  revisionTimeLabel,
} from "@/components/memoHistory/format";
import {
  NO_SELECTION,
  nextSelection,
  type Selection,
  selectedPair,
  selectionRole,
} from "@/components/memoHistory/selection";
import { Button } from "@/components/ui/Button";
import { FormMessage } from "@/components/ui/FormMessage";
import { displayError } from "@/presentation/errorDisplay";
import { loadRevisionPairFn, rollbackMemoFn } from "./action";

type Props = {
  memoId: string;
  latestRevisionNumber: number;
  /**
   * `revisionNumber` ascending, as the usecase returns them — and drawn in
   * that order too (`.thread/3/adr.md` ADR-007).
   */
  revisions: readonly RevisionSummaryView[];
};

const ROW =
  "relative -mx-md flex w-[calc(100%+2*var(--space-md))] cursor-pointer items-center gap-md rounded-md px-md py-row text-left transition-colors hover:bg-neutral-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

const BADGE =
  "flex-none rounded-full bg-primary-lighter px-sm py-xs text-xs font-medium text-primary-darker";

/**
 * The history of one memo: the list, the diff between any two of its
 * revisions, and the rollback (P-05).
 *
 * **This island owns the selection and the diff**, because both are
 * transient state of the screen rather than of the URL: a comparison a
 * reader tries and abandons is not somewhere they should be able to
 * navigate back to, and which memo is being read is already fixed by the
 * route.
 *
 * The two texts come from the server; the comparison is computed here, so
 * a re-picked pair costs one read of two snapshots and nothing per line
 * rendered.
 *
 * **The rollback restores the 比較元 side**, and every label says so —
 * the button, the confirmation and the notice all name that revision, so
 * "この内容" is never a guess about which half of the diff is meant.
 */
export function HistoryBoard({
  memoId,
  latestRevisionNumber,
  revisions,
}: Props) {
  const navigate = useNavigate();
  const router = useRouter();
  const loadPair = useServerFn(loadRevisionPairFn);
  const rollback = useServerFn(rollbackMemoFn);

  const [selection, setSelection] = useState<Selection>(NO_SELECTION);
  const [pair, setPair] = useState<DiffMemoRevisionsOutput | null>(null);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [comparing, startComparing] = useTransition();

  const [confirming, setConfirming] = useState(false);
  const [rollbackError, setRollbackError] = useState<string | null>(null);
  const [unchanged, setUnchanged] = useState(false);
  const [rollingBack, startRollback] = useTransition();

  const confirmMessageId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const rollbackMessageRef = useRef<HTMLParagraphElement>(null);
  // Only an explicit close returns focus to the trigger; closing because the
  // rollback succeeded must leave focus to the page we navigate to.
  const restoreFocus = useRef(false);

  // A single revision has nothing to be compared with and nothing earlier
  // to be restored, so neither control is drawn at all
  // (`spec/pages/index.md` #P-05「リビジョンが1件のみ」).
  const comparable = revisions.length > 1;

  // Re-picking does not cancel the read already in flight, so a slow answer
  // to an abandoned pair could land on top of the current one and leave the
  // row badges naming a pair the diff panel does not show. Each pick opens a
  // new epoch and only the epoch still current may write.
  const epoch = useRef(0);

  const pick = (revisionNumber: number) => {
    const next = nextSelection(selection, revisionNumber);
    setSelection(next);
    setConfirming(false);
    setUnchanged(false);
    setRollbackError(null);
    epoch.current += 1;
    const issuedIn = epoch.current;

    const picked = selectedPair(next);
    if (picked === null) {
      setPair(null);
      setDiffError(null);
      return;
    }
    startComparing(async () => {
      try {
        const result = await loadPair({
          data: {
            memoId,
            baseRevisionNumber: picked.base,
            targetRevisionNumber: picked.target,
          },
        });
        if (epoch.current !== issuedIn) return;
        setPair(result);
        setDiffError(null);
      } catch (error) {
        if (epoch.current !== issuedIn) return;
        setPair(null);
        setDiffError(displayError(error));
      }
    });
  };

  const confirmRollback = (targetRevisionNumber: number) => {
    startRollback(async () => {
      try {
        const result = await rollback({
          data: { memoId, targetRevisionNumber },
        });
        if (result.result === "unchanged") {
          restoreFocus.current = true;
          setConfirming(false);
          setUnchanged(true);
          return;
        }
        setConfirming(false);
        // Both routes cache their loader data indefinitely, so the write has
        // to invalidate before the move or the timeline we land on — and this
        // history list, on the way back — would still hold the old body.
        await router.invalidate();
        // Back to the timeline, positioned on the memo that just changed —
        // the arrival the "履歴" menu item came from, in reverse.
        await navigate({ to: "/", search: { memoId } });
      } catch (error) {
        setRollbackError(displayError(error));
      }
    });
  };

  // Either branch of the confirmation unmounts the button that was pressed, so
  // focus has to be placed by hand or it falls to `<body>`.
  useEffect(() => {
    if (confirming) {
      confirmRef.current?.focus();
      return;
    }
    if (!restoreFocus.current) return;
    restoreFocus.current = false;
    triggerRef.current?.focus();
  }, [confirming]);

  // A failed rollback leaves `confirming` alone, so the effect above never
  // re-runs — and 戻す was `disabled` for the whole round trip, so focus is
  // already on `<body>`. The failure names no control to go back to, so the
  // banner takes it.
  useEffect(() => {
    if (rollbackError === null) return;
    rollbackMessageRef.current?.focus();
  }, [rollbackError]);

  // The LCS table is up to `MAX_TABLE_CELLS` cells; the other four pieces of
  // state on this island re-render it, and only a new pair changes the answer.
  const lines: readonly DiffLine[] | null = useMemo(
    () => (pair === null ? null : diffLines(pair.base.body, pair.target.body)),
    [pair],
  );

  return (
    <>
      <div className="flex flex-col">
        {revisions.map((revision, index) => {
          const role = selectionRole(selection, revision.revisionNumber);
          return (
            <div key={revision.revisionNumber} className="relative">
              {index === 0 ? null : (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 top-0 border-t border-neutral-100"
                />
              )}
              {comparable ? (
                <button
                  type="button"
                  aria-pressed={role !== null}
                  onClick={() => pick(revision.revisionNumber)}
                  className={`${ROW} ${role === null ? "" : "bg-neutral-50"}`}
                >
                  <RevisionInfo revision={revision} />
                  {role === null ? null : <span className={BADGE}>{role}</span>}
                </button>
              ) : (
                <div className="py-row">
                  <RevisionInfo revision={revision} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {comparable ? (
        <p className="mt-md text-sm text-neutral-500">
          2つの版を選ぶと差分が表示されます。最新は
          {revisionLabel(latestRevisionNumber)}です。
        </p>
      ) : null}

      {comparing ? (
        <p role="status" className="mt-lg text-sm text-neutral-500">
          差分を読み込み中…
        </p>
      ) : null}

      {diffError !== null ? (
        <div className="mt-lg">
          <FormMessage>{diffError}</FormMessage>
        </div>
      ) : null}

      {pair !== null && lines !== null ? (
        <section className="mt-section">
          <h3 className="text-sm font-semibold tabular-nums text-neutral-600">
            {revisionLabel(pair.base.revisionNumber)} →{" "}
            {revisionLabel(pair.target.revisionNumber)} の差分
          </h3>

          <div className="mt-lg overflow-x-auto rounded-md border border-neutral-100 bg-bg-card">
            <div className="p-lg text-sm leading-normal">
              {hasDifference(lines) ? (
                lines.map((line) => <DiffRow key={line.index} line={line} />)
              ) : (
                <p className="text-neutral-500">
                  この2つの版に違いはありません。
                </p>
              )}
            </div>
          </div>

          {unchanged ? (
            <p
              role="status"
              className="mt-lg rounded-md bg-warning-bg p-(--pad-input) text-sm text-warning-dark"
            >
              現在の内容が{revisionLabel(pair.base.revisionNumber)}
              と同じだったため、新しい版は積まれませんでした。
            </p>
          ) : null}

          {rollbackError !== null ? (
            <div className="mt-lg">
              <FormMessage ref={rollbackMessageRef}>
                {rollbackError}
              </FormMessage>
            </div>
          ) : null}

          {confirming ? (
            // Not `role="alertdialog"`: there is no focus trap and no
            // `aria-modal`, and the list behind stays operable, so naming it a
            // dialog would promise what this block does not implement — P-05
            // asks for a confirmation, not for a modal.
            <div className="mt-lg flex flex-col items-end gap-md">
              <p
                id={confirmMessageId}
                role="alert"
                className="text-sm text-neutral-700"
              >
                {revisionLabel(pair.base.revisionNumber)}の内容に戻しますか？
                履歴は消えず、同じ内容が新しい版として積まれます。
              </p>
              <div className="flex items-center gap-sm">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    restoreFocus.current = true;
                    setConfirming(false);
                  }}
                  disabled={rollingBack}
                >
                  キャンセル
                </Button>
                <Button
                  ref={confirmRef}
                  type="button"
                  aria-describedby={confirmMessageId}
                  onClick={() => confirmRollback(pair.base.revisionNumber)}
                  pending={rollingBack}
                  pendingLabel="戻しています…"
                >
                  戻す
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-lg flex justify-end">
              <Button
                ref={triggerRef}
                type="button"
                onClick={() => setConfirming(true)}
              >
                {revisionLabel(pair.base.revisionNumber)}の内容に戻す
              </Button>
            </div>
          )}
        </section>
      ) : null}
    </>
  );
}

function RevisionInfo({ revision }: { revision: RevisionSummaryView }) {
  return (
    <div className="min-w-0 flex-1">
      <p className="text-base font-medium tabular-nums text-neutral-900">
        {revisionTimeLabel(revision.createdAt)}
      </p>
      <p className="mt-xs text-xs text-neutral-400">
        {revisionLabel(revision.revisionNumber)} ・ {actorLabel(revision.actor)}
      </p>
    </div>
  );
}

const DIFF_ROW: Readonly<Record<DiffLine["kind"], string>> = {
  added: "bg-success-bg text-success-dark",
  removed: "bg-error-bg text-error-dark",
  context: "text-neutral-900",
};

const DIFF_MARK: Readonly<Record<DiffLine["kind"], string>> = {
  added: "+",
  removed: "−",
  context: " ",
};

function DiffRow({ line }: { line: DiffLine }) {
  return (
    <div className={`flex gap-sm py-xs ${DIFF_ROW[line.kind]}`}>
      <span aria-hidden="true" className="w-4 flex-none text-center">
        {DIFF_MARK[line.kind]}
      </span>
      <span className="flex-1 whitespace-pre-wrap wrap-break-word">
        {line.text}
      </span>
    </div>
  );
}
