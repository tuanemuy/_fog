"use client";

import type {
  ConflictView,
  SourceDocumentView,
  TimelineItemView,
} from "@repo/core/application/memo/view";
import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  memo,
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useId,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  selectTrailSection,
  sourceDocumentStep,
} from "@/components/document/format";
import {
  revisionLabel,
  revisionTimeLabel,
} from "@/components/memoHistory/format";
import {
  conflictActorLabel,
  memoElementId,
  timeLabel,
} from "@/components/timeline/format";
import { MemoBodyText } from "@/components/timeline/memoText";
import { MEMO_BODY_MAX_LENGTH } from "@/components/timeline/schema";
import { FormMessage } from "@/components/ui/FormMessage";
import { displayError } from "@/presentation/errorDisplay";
import { editMemoFn } from "./action";

const ICON_BUTTON =
  "inline-flex size-7 flex-none cursor-pointer items-center justify-center rounded-sm text-neutral-500 transition-colors hover:text-neutral-900 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

const POP_ITEM =
  "flex w-full cursor-pointer items-center gap-sm rounded-md p-(--pad-menu) text-left text-sm font-medium text-neutral-900 no-underline transition-colors hover:bg-neutral-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

const EDIT_ACTION =
  "cursor-pointer rounded-sm text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-default disabled:text-neutral-400";

function MenuIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="none"
      className="size-icon-sm"
    >
      <circle cx="3" cy="8" r="1.4" fill="currentColor" />
      <circle cx="8" cy="8" r="1.4" fill="currentColor" />
      <circle cx="13" cy="8" r="1.4" fill="currentColor" />
    </svg>
  );
}

function EditIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className="size-icon-sm flex-none text-neutral-500"
    >
      <path
        d="M13.5 3.5L16.5 6.5L7 16H4V13L13.5 3.5Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function HistoryIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className="size-icon-sm flex-none text-neutral-500"
    >
      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M10 6.2V10L12.6 11.6"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * One memo in the timeline, with the actions that act on it alone.
 *
 * `id` is on the element because a positioned arrival scrolls to it, and
 * `highlighted` is what marks the memo that arrival was aimed at.
 *
 * `pending` is a memo that has been typed and not yet acknowledged. It is
 * dimmed rather than hidden or badged: the point of showing it at once is
 * that the list already reads the way it will, and anything louder would
 * undo that. Such a memo has no id on the server yet, so it carries no
 * action menu.
 *
 * **The leaf owns editing, and that follows from what editing is.** An
 * inline edit does not change which memos are in the list — this component
 * survives it — so the optimistic body belongs here, item-local, together
 * with the server function and the failure UI. Membership changes (a post,
 * a delete) cannot be owned here and are the list island's; deletion in
 * particular is another slice's and is deliberately absent from the menu
 * rather than present and inert.
 *
 * **Memoized on purpose.** The composer's draft lives in the island that
 * owns the list, so every keystroke re-renders the whole timeline; `item`
 * is a reference straight off the loaded page and the other two props are
 * booleans, so the comparison holds and a body is re-parsed only when it
 * actually changes.
 */
export const MemoEntry = memo(function MemoEntry({
  item,
  highlighted = false,
  pending = false,
}: {
  item: TimelineItemView;
  highlighted?: boolean;
  pending?: boolean;
}) {
  return (
    <article
      id={memoElementId(item.id)}
      aria-current={highlighted ? "true" : undefined}
      className={`relative py-sm transition-colors ${
        highlighted ? "-mx-md rounded-md bg-primary-lighter px-md" : ""
      } ${pending ? "opacity-60" : ""}`}
    >
      {pending ? (
        <>
          <div className="flex items-center justify-between gap-sm">
            <TimeLabel at={item.postedAt} />
            <span className="text-xs text-neutral-400">送信中…</span>
          </div>
          <div className="pt-xs">
            <MemoBodyText body={item.body} />
          </div>
        </>
      ) : (
        <MemoEntryBody item={item} />
      )}
    </article>
  );
});

function TimeLabel({ at }: { at: Date }) {
  return (
    <span className="block text-xs font-medium tabular-nums tracking-label text-neutral-400">
      {timeLabel(at)}
    </span>
  );
}

/**
 * What the round trip can answer with, beyond the body simply being
 * rewritten.
 *
 * Only the save's own reply builds one of these. The local empty-draft
 * guard deliberately has no shape here and holds no message of its own —
 * it is derived from the draft below — so it cannot displace a conflict,
 * which `cancelEditing` reads to decide whether closing has to reconcile.
 */
type EditFailure = Readonly<
  | { kind: "conflict"; conflict: ConflictView }
  | { kind: "error"; message: string }
>;

function MemoEntryBody({ item }: { item: TimelineItemView }) {
  const router = useRouter();
  const editMemo = useServerFn(editMemoFn);
  const menuId = useId();

  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.body);
  const [failure, setFailure] = useState<EditFailure | null>(null);
  const [emptyDraftRejected, setEmptyDraftRejected] = useState(false);
  const [saving, startSaving] = useTransition();
  const [reloading, startReloading] = useTransition();

  // Derived rather than stored, which is what keeps the local guard from
  // ever holding a message: there is no slot that could still say "empty"
  // about a draft that has since been typed into, and none that could be
  // written into `failure`.
  const emptyDraft = emptyDraftRejected && draft.trim().length === 0;

  // What a save has already been acknowledged with, held here and not only
  // in `useOptimistic` because the route's loader forwards its RSC payload
  // unresolved: `router.invalidate()` settles a round trip before the page
  // carrying the new body arrives, and a body that ended with the
  // transition would flick back to the old text in between. The version
  // travels with the body because they are one answer: carrying the text
  // forward without its OCC token makes the next save in that same window
  // report a conflict against the reader's own edit.
  const [saved, setSaved] = useState<{ body: string; version: number } | null>(
    null,
  );
  const [fromServer, setFromServer] = useState(item);
  if (fromServer !== item) {
    setFromServer(item);
    setSaved(null);
  }

  // The editor's open state rides along with the body, and it has to: a
  // plain `setState` made inside an action does not commit until that action
  // settles, so `setEditing(false)` at the top of the save lands with the
  // answer a round trip later. Only the optimistic value renders while the
  // action is in flight — reading `editing` straight from `useState` here is
  // what leaves the optimistic body with no render it is ever visible in.
  // The reducer takes only the body and always closes, so there is no shape
  // in which a save optimistically *opens* the editor.
  const [view, showSaving] = useOptimistic(
    { body: saved?.body ?? item.body, editing },
    (_current, next: string) => ({ body: next, editing: false }),
  );

  const menuRef = useRef<HTMLDivElement>(null);
  const menuListRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const errorMessageRef = useRef<HTMLParagraphElement>(null);
  const refocusDraft = useRef(false);
  const refocusMenu = useRef(false);

  // An effect and not `requestAnimationFrame`: the editor is re-opened from
  // inside `startSaving`, whose commit lands when the action settles rather
  // than on the next frame, so a frame callback would run while the textarea
  // is still unmounted. Both focus effects key off what is on screen —
  // `view.editing` — because focus follows the rendered editor, not the
  // state that is still waiting for the round trip.
  useEffect(() => {
    if (!view.editing || !refocusDraft.current) return;
    refocusDraft.current = false;
    draftRef.current?.focus();
  }, [view.editing]);

  // Closing unmounts the textarea and both editor buttons, so focus would
  // fall to `<body>`; the menu trigger is where this memo's actions start,
  // and the same place Escape on the menu returns to. All three closes raise
  // the flag; what it rules out is the first render, where `editing` starts
  // false with nothing having been closed.
  useEffect(() => {
    if (view.editing || !refocusMenu.current) return;
    refocusMenu.current = false;
    menuButtonRef.current?.focus();
  }, [view.editing]);

  // Only the round trip writes `failure`, and it closed the editor before
  // sending, so nothing being typed into is focused when the answer lands. A
  // save that failed outright names no field, so the banner takes it; a
  // conflict has a draft to keep typing in and goes to the textarea instead.
  useEffect(() => {
    if (failure?.kind !== "error") return;
    errorMessageRef.current?.focus();
  }, [failure]);

  // A popover that only closed on its own items would stay open behind the
  // next one the reader opens, and Escape is what a menu is expected to
  // answer to.
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const node = menuRef.current;
      if (node !== null && !node.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const menuItems = () =>
    Array.from(
      menuListRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ??
        [],
    );

  // `role="menu"` promises a widget whose focus is managed, so opening has
  // to put focus inside it — the same move the nav sheet makes.
  useEffect(() => {
    if (!menuOpen) return;
    menuListRef.current
      ?.querySelector<HTMLElement>('[role="menuitem"]')
      ?.focus();
  }, [menuOpen]);

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = menuItems();
    if (items.length === 0) return;
    const from = items.indexOf(document.activeElement as HTMLElement);
    const to =
      event.key === "ArrowDown"
        ? (from + 1) % items.length
        : event.key === "ArrowUp"
          ? (from - 1 + items.length) % items.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? items.length - 1
              : null;
    if (to === null) return;
    event.preventDefault();
    items[to]?.focus();
  };

  // The box follows what is in it, as the composer's does, so a memo is
  // edited in the shape it is read. Emptying it hands the height back to
  // `rows`, which is the shape a cleared editor returns to.
  useEffect(() => {
    const node = draftRef.current;
    if (node === null || !view.editing) return;
    node.style.height = "auto";
    if (draft.length > 0) node.style.height = `${node.scrollHeight}px`;
  }, [draft, view.editing]);

  const startEditing = () => {
    setMenuOpen(false);
    setDraft(saved?.body ?? item.body);
    setFailure(null);
    setEmptyDraftRejected(false);
    setEditing(true);
    // Focus after the textarea exists; `requestAnimationFrame` is enough
    // because the state change above commits before the next frame.
    requestAnimationFrame(() => draftRef.current?.focus());
  };

  // The draft is dropped by this, so the editor stays up — and the warning
  // with it — until the newer body has actually arrived; closing first
  // would blank the memo mid-flight.
  const reloadAndClose = () => {
    startReloading(async () => {
      await router.invalidate();
      setFailure(null);
      refocusMenu.current = true;
      setEditing(false);
    });
  };

  const cancelEditing = () => {
    // Once the warning has been shown, this component knows the displayed
    // body is stale, and closing without reconciling would leave that body
    // on screen with nothing left saying so.
    if (failure?.kind === "conflict") {
      reloadAndClose();
      return;
    }
    refocusMenu.current = true;
    setEditing(false);
    setFailure(null);
  };

  // Omitting `expectedVersion` means "the newest token this component has
  // been handed"; "そのまま保存" is the one caller that names another.
  const save = (expectedVersion?: number) => {
    const version = expectedVersion ?? saved?.version ?? item.version;
    const next = draft;
    // An empty memo is not a thing the domain has, and asking it to say so
    // costs a round trip — so this one never leaves the browser. It stays
    // out of `failure` on purpose: `そのまま保存` and Ctrl+Enter both reach
    // here while a conflict is showing, and overwriting it would drop the
    // reconciliation `cancelEditing` runs off that warning.
    if (next.trim().length === 0) {
      setEmptyDraftRejected(true);
      return;
    }
    startSaving(async () => {
      // Closes the editor and shows the new body in the same optimistic
      // render; `setEditing(false)` alongside it is what makes that closure
      // survive the action settling.
      showSaving(next);
      refocusMenu.current = true;
      setEditing(false);
      try {
        const result = await editMemo({
          data: { memoId: item.id, body: next, expectedVersion: version },
        });
        // Somebody else got there first: nothing was written, and the
        // reader decides whether to re-apply on top of what is there now.
        if (result.result === "conflict") {
          setFailure({ kind: "conflict", conflict: result.conflict });
          refocusDraft.current = true;
          setEditing(true);
          return;
        }
        setSaved({ body: result.memo.body, version: result.memo.version });
        setFailure(null);
        await router.invalidate();
      } catch (error) {
        setFailure({ kind: "error", message: displayError(error) });
        setEditing(true);
      }
    });
  };

  return (
    <>
      <div className="flex items-center justify-between gap-sm">
        <TimeLabel at={item.postedAt} />
        <div ref={menuRef} className="relative flex-none">
          <button
            type="button"
            ref={menuButtonRef}
            aria-label="メモの操作"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-controls={menuOpen ? menuId : undefined}
            onClick={() => setMenuOpen((open) => !open)}
            className={ICON_BUTTON}
          >
            <MenuIcon />
          </button>
          {menuOpen ? (
            <div
              id={menuId}
              ref={menuListRef}
              role="menu"
              onKeyDown={onMenuKeyDown}
              className="absolute right-0 top-7 z-20 min-w-popover rounded-popover bg-bg-card p-xs shadow-md"
            >
              <button
                type="button"
                role="menuitem"
                onClick={startEditing}
                className={POP_ITEM}
              >
                <EditIcon />
                編集
              </button>
              <Link
                role="menuitem"
                to="/memos/$memoId/history"
                params={{ memoId: item.id }}
                onClick={() => setMenuOpen(false)}
                className={POP_ITEM}
              >
                <HistoryIcon />
                履歴
              </Link>
            </div>
          ) : null}
        </div>
      </div>

      <div className="pt-xs">
        {view.editing ? (
          <div className="flex flex-col gap-sm">
            <textarea
              ref={draftRef}
              rows={2}
              value={draft}
              onChange={(event) => setDraft(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  cancelEditing();
                  return;
                }
                // A memo is a block of text, so Enter is a newline and the
                // chord is what saves — the same rule as the composer's.
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  save();
                }
              }}
              aria-label="メモを編集（Ctrl+Enter / ⌘+Enter で保存）"
              maxLength={MEMO_BODY_MAX_LENGTH}
              className="max-h-[50vh] w-full resize-none rounded-md bg-bg-input p-(--pad-input) text-base text-neutral-900 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            />
            {/* Announced but never focused, unlike every other use of this
                banner: the reader is typing in the box right above it, and
                that box is the one place the message points at. */}
            {emptyDraft ? (
              <FormMessage>メモを入力してください</FormMessage>
            ) : null}
            <div className="flex items-center justify-end gap-md">
              <button
                type="button"
                onClick={cancelEditing}
                disabled={saving || reloading}
                className={`${EDIT_ACTION} text-neutral-600 hover:text-neutral-900`}
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={() => save()}
                disabled={saving || reloading || draft.trim().length === 0}
                className={`${EDIT_ACTION} text-primary-dark hover:text-primary-darker`}
              >
                {saving ? "保存中…" : "保存"}
              </button>
            </div>
          </div>
        ) : (
          <div className={saving ? "opacity-60" : ""}>
            <MemoBodyText body={view.body} />
            <SourceDocumentLinks documents={item.sourceDocuments} />
          </div>
        )}

        {failure?.kind === "error" ? (
          <div className="pt-sm">
            <FormMessage ref={errorMessageRef}>{failure.message}</FormMessage>
          </div>
        ) : null}

        {failure?.kind === "conflict" ? (
          <EditConflictNotice
            conflict={failure.conflict}
            saving={saving}
            reloading={reloading}
            onSaveAnyway={() => save(failure.conflict.currentVersion)}
            onReload={reloadAndClose}
          />
        ) : null}
      </div>
    </>
  );
}

const DOC_LINK =
  "inline-flex items-center gap-1.5 rounded-full [border:var(--border-input)] bg-bg-card px-3 py-1.5 text-xs font-medium no-underline transition-colors";

function JumpArrowIcon({ muted }: { muted: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className={`size-icon-xs flex-none ${
        muted ? "text-neutral-300" : "text-primary"
      }`}
    >
      <path
        d="M5 15L15 5M15 5H7.5M15 5V12.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * The documents this memo was used as a source for (S-TL-07).
 *
 * This is the memo side of the same trail P-08 draws, so which step leads
 * anywhere and how many of them there have to be for the area to appear
 * are both `document/format.ts`'s answers rather than a second copy of
 * them here. A soft-deleted document is a `<span>` and not a disabled
 * link; a hard-deleted one never reaches this list, so a memo nothing
 * points at draws nothing rather than an empty row.
 */
function SourceDocumentLinks({
  documents,
}: {
  documents: readonly SourceDocumentView[];
}) {
  if (selectTrailSection(documents.length) === "hidden") return null;
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-sm">
      {documents.map((document) => {
        const step = sourceDocumentStep(document);
        return step.kind === "static" ? (
          <span
            key={document.documentId}
            className={`${DOC_LINK} border-dashed text-neutral-400`}
          >
            <JumpArrowIcon muted />
            {step.label}
          </span>
        ) : (
          <Link
            key={document.documentId}
            to="/documents/$documentId"
            params={{ documentId: document.documentId }}
            className={`${DOC_LINK} text-neutral-600 hover:border-primary-light hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus`}
          >
            <JumpArrowIcon muted={false} />
            {step.label}
          </Link>
        );
      })}
    </div>
  );
}

/**
 * The warning shown when the memo moved on while it was being edited.
 *
 * It names who and when, and shows what is there now, because the choice
 * it asks for — keep typing, or write over it — cannot be made without
 * both. "そのまま保存" re-runs the save against
 * `conflict.currentVersion`, so the interleaved edit stays in the history
 * rather than being overwritten.
 */
function EditConflictNotice({
  conflict,
  saving,
  reloading,
  onSaveAnyway,
  onReload,
}: {
  conflict: ConflictView;
  saving: boolean;
  reloading: boolean;
  onSaveAnyway: () => void;
  onReload: () => void;
}) {
  return (
    <div
      role="alert"
      className="mt-sm rounded-md bg-warning-bg p-(--pad-input) text-sm text-warning-dark"
    >
      <p>
        編集中に{conflictActorLabel(conflict.latestRevision.actor)}
        がこのメモを更新しました（
        {revisionTimeLabel(conflict.latestRevision.createdAt)} ・{" "}
        {revisionLabel(conflict.latestRevision.revisionNumber)}）。
      </p>
      <p className="mt-sm whitespace-pre-wrap wrap-break-word rounded-md bg-bg-card p-(--pad-input) text-neutral-900">
        {conflict.currentBody}
      </p>
      <div className="mt-sm flex items-center justify-end gap-md">
        <button
          type="button"
          onClick={onReload}
          disabled={saving || reloading}
          className={`${EDIT_ACTION} text-neutral-700 hover:text-neutral-900`}
        >
          {reloading ? "読み込み中…" : "最新を読み込む"}
        </button>
        <button
          type="button"
          onClick={onSaveAnyway}
          disabled={saving || reloading}
          className={`${EDIT_ACTION} text-primary-dark hover:text-primary-darker`}
        >
          {saving ? "保存中…" : "そのまま保存"}
        </button>
      </div>
    </div>
  );
}
