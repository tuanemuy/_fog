"use client";

import type {
  RelatedMemoView,
  TopicDocumentView,
  TopicView,
} from "@repo/core/application/knowledge/view";
import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useId,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";
import { postedLabel, updatedLabel } from "@/components/topics/format";
import {
  TOPIC_DESCRIPTION_MAX_LENGTH,
  TOPIC_NAME_MAX_LENGTH,
  toDescription,
} from "@/components/topics/schema";
import { FormMessage } from "@/components/ui/FormMessage";
import { displayError } from "@/presentation/errorDisplay";
import { editTopicFn, setTopicArchivedFn } from "./action";

const ICON_BUTTON =
  "inline-flex size-7 flex-none cursor-pointer items-center justify-center rounded-sm text-neutral-500 transition-colors hover:text-neutral-900 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

const POP_ITEM =
  "flex w-full cursor-pointer items-center gap-sm rounded-md p-(--pad-menu) text-left text-sm font-medium text-neutral-900 no-underline transition-colors hover:bg-neutral-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus aria-disabled:cursor-default aria-disabled:text-neutral-400";

const EDIT_ACTION =
  "cursor-pointer rounded-sm text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-default disabled:text-neutral-400";

const SECTION_LABEL =
  "mt-section border-t border-neutral-100 pt-lg text-xs font-semibold tracking-label text-neutral-600";

const ROW =
  "flex items-center gap-3 rounded-md py-row no-underline transition-colors";

const FIELD =
  "w-full rounded-md bg-bg-input p-(--pad-input) text-base text-neutral-900 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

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

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className="size-icon-sm flex-none text-neutral-500"
    >
      <path
        d="M4.5 10.5L8.5 14.5L15.5 5.5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function JumpIcon({ muted }: { muted: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className={`size-icon-md flex-none ${
        muted ? "text-neutral-300" : "text-primary"
      }`}
    >
      <path
        d="M5 15L15 5M15 5H7.5M15 5V12.5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className="size-icon-xs flex-none text-primary"
    >
      <path
        d="M10 4V16M4 10H16"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

type TopicState = Readonly<{
  name: string;
  description: string | null;
  status: "active" | "archived";
}>;

/**
 * One topic in detail, with the two edits that act on it (P-07).
 *
 * **This screen owns its mutations, and that follows from what they are.**
 * Renaming, re-describing and completing do not change which topics are in
 * any list this page draws — the page survives all three — so the
 * optimistic state belongs here, together with the server functions and the
 * failure UI. Completing does move the topic between the sections of the
 * list screen, but that is a different page and `router.invalidate()`
 * re-bases it on the way back.
 *
 * **The word「アーカイブ」never appears.** The domain and the database call
 * the state `archived`; the reader is offered「完了にする」and「完了を解除」
 * (`spec/scenario/document.md#S-DT-03`). Deleting is another slice's and is
 * deliberately absent from the menu rather than present and inert — which
 * is also what keeps completion from being offered beside a destructive
 * action.
 */
export function TopicDetailBoard({
  topic,
  documents,
  relatedMemos,
}: {
  topic: TopicView;
  documents: readonly TopicDocumentView[];
  relatedMemos: readonly RelatedMemoView[];
}) {
  const router = useRouter();
  const editTopic = useServerFn(editTopicFn);
  const setArchived = useServerFn(setTopicArchivedFn);
  const menuId = useId();
  const nameErrorId = useId();

  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [nameDraft, setNameDraft] = useState(topic.name);
  const [descriptionDraft, setDescriptionDraft] = useState(
    topic.description ?? "",
  );
  const [emptyNameRejected, setEmptyNameRejected] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const [toggling, startToggling] = useTransition();

  // Derived rather than stored, which is what keeps the local guard from
  // ever holding a message about a name that has since been typed into.
  const emptyName = emptyNameRejected && nameDraft.trim().length === 0;

  // What a save has already been acknowledged with, held here and not only
  // in `useOptimistic` because the route's loader forwards its RSC payload
  // unresolved: `router.invalidate()` settles a round trip before the page
  // carrying the new values arrives, and a name that ended with the
  // transition would flick back to the old one in between.
  const [saved, setSaved] = useState<TopicState | null>(null);
  const [fromServer, setFromServer] = useState(topic);
  if (fromServer !== topic) {
    setFromServer(topic);
    setSaved(null);
  }

  const current: TopicState = saved ?? {
    name: topic.name,
    description: topic.description,
    status: topic.status,
  };

  // The editor's open state rides along with the values, and it has to: a
  // plain `setState` made inside a transition does not commit until that
  // transition settles, so closing at the top of the save would land with
  // the answer a round trip later.
  const [view, showPending] = useOptimistic(
    { ...current, editing },
    (_previous, next: TopicState) => ({ ...next, editing: false }),
  );

  const menuRef = useRef<HTMLDivElement>(null);
  const menuListRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const errorMessageRef = useRef<HTMLParagraphElement>(null);
  const refocusMenu = useRef(false);

  // Closing unmounts the fields and both editor buttons, so focus would
  // fall to `<body>`; the menu trigger is where this topic's actions start.
  useEffect(() => {
    if (view.editing || !refocusMenu.current) return;
    refocusMenu.current = false;
    menuButtonRef.current?.focus();
  }, [view.editing]);

  useEffect(() => {
    if (failure === null) return;
    errorMessageRef.current?.focus();
  }, [failure]);

  // A popover that only closed on its own items would stay open behind the
  // next thing the reader does, and Escape is what a menu answers to.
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

  // `role="menu"` promises a widget whose focus is managed, so opening has
  // to put focus inside it.
  useEffect(() => {
    if (!menuOpen) return;
    menuListRef.current
      ?.querySelector<HTMLElement>('[role="menuitem"]')
      ?.focus();
  }, [menuOpen]);

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      menuListRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ??
        [],
    );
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

  const startEditing = () => {
    setMenuOpen(false);
    setNameDraft(current.name);
    setDescriptionDraft(current.description ?? "");
    setEmptyNameRejected(false);
    setFailure(null);
    setEditing(true);
    requestAnimationFrame(() => nameRef.current?.focus());
  };

  const cancelEditing = () => {
    refocusMenu.current = true;
    setEditing(false);
    setFailure(null);
  };

  const save = () => {
    const name = nameDraft;
    const description = toDescription(descriptionDraft);
    // An unnamed topic is not a thing the domain has, and asking it to say
    // so costs a round trip — so this one never leaves the browser.
    if (name.trim().length === 0) {
      setEmptyNameRejected(true);
      return;
    }
    const next: TopicState = {
      name: name.trim(),
      description,
      status: current.status,
    };
    startSaving(async () => {
      showPending(next);
      refocusMenu.current = true;
      setEditing(false);
      try {
        const result = await editTopic({
          data: { topicId: topic.id, name, description },
        });
        setSaved({
          name: result.name,
          description: result.description,
          status: result.status,
        });
        setFailure(null);
        await router.invalidate();
      } catch (error) {
        setFailure(displayError(error));
        setEditing(true);
      }
    });
  };

  const toggleArchived = () => {
    setMenuOpen(false);
    menuButtonRef.current?.focus();
    const archived = current.status !== "archived";
    startToggling(async () => {
      showPending({
        ...current,
        status: archived ? "archived" : "active",
      });
      try {
        const result = await setArchived({
          data: { topicId: topic.id, archived },
        });
        setSaved({
          name: result.name,
          description: result.description,
          status: result.status,
        });
        setFailure(null);
        await router.invalidate();
      } catch (error) {
        setFailure(displayError(error));
      }
    });
  };

  const completed = view.status === "archived";
  // `aria-disabled` rather than `disabled`, because a `role="menu"` whose
  // every item is unreachable has nowhere to put focus while a save is in
  // flight. It only announces the state, so each handler guards itself.
  // Both go inert while the editor is open: reopening it would overwrite
  // what has been typed with the server's values, with nothing asked.
  const editInert = saving || toggling || view.editing;
  const toggleInert = toggling || saving || view.editing;

  return (
    <>
      <div
        ref={menuRef}
        className="relative flex items-start justify-between gap-sm"
      >
        <div className="min-w-0">
          <h3 className="text-xl font-bold leading-tight text-neutral-900">
            {view.name}
          </h3>
          {completed ? (
            <p className="mt-sm text-xs font-medium tracking-label text-neutral-500">
              完了済み
            </p>
          ) : null}
        </div>
        <button
          type="button"
          ref={menuButtonRef}
          aria-label="トピックの操作"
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
            className="absolute right-0 top-8 z-20 min-w-popover rounded-popover bg-bg-card p-xs shadow-md"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                if (editInert) return;
                startEditing();
              }}
              aria-disabled={editInert}
              className={POP_ITEM}
            >
              <EditIcon />
              編集
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                if (toggleInert) return;
                toggleArchived();
              }}
              aria-disabled={toggleInert}
              className={POP_ITEM}
            >
              <CheckIcon />
              {completed ? "完了を解除" : "完了にする"}
            </button>
          </div>
        ) : null}
      </div>

      {view.editing ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
          className="mt-md flex flex-col gap-sm"
        >
          <input
            ref={nameRef}
            type="text"
            value={nameDraft}
            onChange={(event) => setNameDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                cancelEditing();
              }
            }}
            aria-label="トピック名"
            aria-invalid={emptyName}
            aria-describedby={emptyName ? nameErrorId : undefined}
            maxLength={TOPIC_NAME_MAX_LENGTH}
            className={FIELD}
          />
          {/* Announced but never focused: the reader is typing in the box
              right above it, and that box is what the message points at. */}
          {emptyName ? (
            <p id={nameErrorId} role="alert" className="text-sm text-error">
              トピック名を入力してください
            </p>
          ) : null}
          <textarea
            rows={3}
            value={descriptionDraft}
            onChange={(event) => setDescriptionDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                cancelEditing();
                return;
              }
              // A description is a block of text, so Enter is a newline here
              // and the chord is what saves — the same rule the composer and
              // the memo editor follow.
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="説明（任意）"
            aria-label="トピックの説明（任意。Ctrl+Enter / ⌘+Enter で保存）"
            maxLength={TOPIC_DESCRIPTION_MAX_LENGTH}
            className={`${FIELD} resize-none`}
          />
          <div className="flex items-center justify-end gap-md">
            <button
              type="button"
              onClick={cancelEditing}
              disabled={saving}
              className={`${EDIT_ACTION} text-neutral-600 hover:text-neutral-900`}
            >
              キャンセル
            </button>
            <button
              type="submit"
              disabled={saving}
              className={`${EDIT_ACTION} text-primary-dark hover:text-primary-darker`}
            >
              {saving ? "保存中…" : "保存"}
            </button>
          </div>
        </form>
      ) : view.description !== null ? (
        <p className="mt-2.5 text-sm leading-normal text-neutral-600">
          {view.description}
        </p>
      ) : null}

      {failure !== null ? (
        <div className="pt-sm">
          <FormMessage ref={errorMessageRef}>{failure}</FormMessage>
        </div>
      ) : null}

      <h4 className={SECTION_LABEL}>ドキュメント</h4>
      {documents.length === 0 ? (
        <div className="mt-3 pt-lg">
          <p className="text-base text-neutral-600">
            このトピックにはまだドキュメントがありません
          </p>
          <p className="mt-sm text-sm text-neutral-500">
            メモから書き起こしたドキュメントがここに並びます。
          </p>
        </div>
      ) : (
        <ul className="mt-3">
          {documents.map((document) => (
            <li
              key={document.id}
              className="border-t border-neutral-100 first:border-t-0"
            >
              <Link
                to="/documents/$documentId"
                params={{ documentId: document.id }}
                className={`${ROW} hover:bg-neutral-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-medium text-neutral-900">
                    {document.title}
                  </span>
                  <span className="mt-1.5 block text-xs text-neutral-400">
                    {updatedLabel(document.updatedAt)}
                  </span>
                </span>
                <JumpIcon muted={false} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {/* Outside the two branches above, so the way to write the first
          document is reachable from the empty state as well as from a
          list that already has some (`spec/pages/index.md#P-07`). */}
      <Link
        to="/topics/$topicId/documents/new"
        params={{ topicId: topic.id }}
        className={`${ROW} mt-3 border-t border-neutral-100 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus`}
      >
        <PlusIcon />
        <span className="text-base font-medium text-primary-dark">
          新しいドキュメント
        </span>
      </Link>

      {relatedMemos.length > 0 ? (
        <>
          <h4 className={SECTION_LABEL}>関連メモ</h4>
          <ul className="mt-3">
            {relatedMemos.map((memo) => (
              <li
                key={memo.memoId}
                className="border-t border-neutral-100 first:border-t-0"
              >
                <RelatedMemoRow memo={memo} />
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}

/**
 * One memo a document under this topic was written from.
 *
 * A soft-deleted memo keeps its place — the trail from the topic to its
 * source still reads — but leads nowhere and says so, which is why it is
 * drawn as a `<div>` and not a disabled link. A hard-deleted one has no
 * link left at all and never reaches this list.
 */
function RelatedMemoRow({ memo }: { memo: RelatedMemoView }) {
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-medium tabular-nums tracking-label text-neutral-400">
          {postedLabel(memo.postedAt)}
        </span>
        <span
          className={`mt-1.5 line-clamp-2 text-base leading-relaxed wrap-break-word ${
            memo.deleted ? "text-neutral-400" : "text-neutral-700"
          }`}
        >
          {memo.deleted ? "削除済みのメモ" : memo.snippet}
        </span>
      </span>
      <JumpIcon muted={memo.deleted} />
    </>
  );

  if (memo.deleted) {
    return <div className={ROW}>{body}</div>;
  }
  return (
    <Link
      to="/"
      search={{ memoId: memo.memoId }}
      className={`${ROW} hover:bg-neutral-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus`}
    >
      {body}
      {/* Where the row leads, added to its name rather than put in an
          `aria-label`, which would replace the date and the snippet and
          leave every row announced alike. */}
      <span className="sr-only">タイムラインで表示</span>
    </Link>
  );
}
