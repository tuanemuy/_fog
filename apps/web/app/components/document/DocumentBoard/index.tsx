"use client";

import type {
  DocumentView,
  SourceMemoView,
} from "@repo/core/application/knowledge/view";
import { Link } from "@tanstack/react-router";
import { DocumentBodyText } from "@/components/document/documentText";
import {
  documentUpdatedLabel,
  sourceMemoStep,
  sourcePostedLabel,
} from "@/components/document/format";

const ROW =
  "relative flex items-center gap-3 rounded-md py-row no-underline transition-colors";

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
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * One document, with the memos it was written from (P-08).
 *
 * **A reading screen and nothing else in this slice.** Editing, history
 * and deletion belong to later ones and are deliberately absent rather than
 * present and inert — an affordance that leads nowhere is worse than none.
 *
 * The line above the title is the topic the document belongs to, which is
 * also the way back into it.
 *
 * The「出典」area is absent rather than empty when there are no source
 * memos: a bare heading would claim the document has a trail it does not
 * (`spec/pages/index.md#P-08`).
 *
 * **The title is an `<h3>`, not the `<h1>` the design mock draws.** The
 * shell puts an `<h1 class="sr-only">` on every screen and the route adds
 * the page's `<h2>`, so the mock's tag would land a second `<h1>` after an
 * `<h2>`; the ladder continues at `<h3>` for the title and `<h4>` for
 * everything under it — the「出典」heading and the body's `##` — which is
 * the same shape トピック詳細 uses. The mock is standalone HTML with
 * neither of those above it, so its levels do not carry over; the sizes
 * are carried by the classes and are unchanged.
 */
export function DocumentBoard({
  document,
  topicName,
  sourceMemos,
}: {
  document: DocumentView;
  /**
   * `null` when the topic could not be read; the link then falls back to a
   * generic label rather than naming the topic.
   */
  topicName: string | null;
  sourceMemos: readonly SourceMemoView[];
}) {
  return (
    <>
      <p className="text-sm text-neutral-600">
        <Link
          to="/topics/$topicId"
          params={{ topicId: document.topicId }}
          className="rounded-sm text-neutral-600 no-underline transition-colors hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {topicName ?? "所属トピック"}
        </Link>
      </p>
      <h3 className="mt-sm text-xl font-bold leading-tight text-neutral-900">
        {document.title}
      </h3>
      <p className="mt-2.5 text-xs tabular-nums text-neutral-400">
        {documentUpdatedLabel(document.updatedAt)}
      </p>

      {/* The mock's `.doc-body`: paragraphs and list items are read at
          `--leading-loose`, one step looser than the `leading-normal` the
          memo renderer writes onto each of them. A bare `leading-loose`
          here would be inherited by neither, so the two are named. */}
      <div className="mt-section [&_li]:leading-loose [&_p]:leading-loose">
        <DocumentBodyText body={document.body} />
      </div>

      {sourceMemos.length > 0 ? (
        <section
          aria-label="元になったメモ"
          className="mt-section border-t border-neutral-100 pt-lg"
        >
          <h4 className="text-xs font-semibold tracking-label text-neutral-600">
            出典
          </h4>
          <ul className="mt-3">
            {sourceMemos.map((source) => (
              <li
                key={source.memoId}
                className="border-t border-neutral-100 first:border-t-0"
              >
                <SourceMemoRow source={source} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

/**
 * One memo this document was written from.
 *
 * Whether the row leads anywhere is `sourceMemoStep`'s answer, so a
 * soft-deleted memo is drawn as a `<div>` and not a disabled link: the
 * trail still reads while leading nowhere. A hard-deleted one has no link
 * left at all and never reaches this list.
 */
function SourceMemoRow({ source }: { source: SourceMemoView }) {
  const step = sourceMemoStep(source);
  const muted = step.kind === "static";
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-medium tabular-nums tracking-label text-neutral-400">
          {sourcePostedLabel(source.postedAt)}
        </span>
        <span
          className={`mt-1.5 line-clamp-2 text-base leading-relaxed wrap-break-word ${
            muted ? "text-neutral-400" : "text-neutral-700"
          }`}
        >
          {step.label}
        </span>
      </span>
      <JumpIcon muted={muted} />
    </>
  );

  if (step.kind === "static") {
    return <div className={ROW}>{body}</div>;
  }
  return (
    <Link
      to="/"
      search={{ memoId: source.memoId }}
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
