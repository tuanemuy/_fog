"use client";

import type {
  DocumentView,
  SourceMemoView,
} from "@repo/core/application/knowledge/view";
import { Link } from "@tanstack/react-router";
import { DocumentBodyText } from "@/components/document/documentText";
import {
  documentUpdatedLabel,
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
 * The heading is the topic the document belongs to, which is also the way
 * back into it; the title is the page's `<h1>` because the document *is*
 * what this page is about.
 */
export function DocumentBoard({
  document,
  topicName,
  sourceMemos,
}: {
  document: DocumentView;
  /** `null` when the topic could not be read; the link then names the id. */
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
      <h1 className="mt-sm text-xl font-bold leading-tight text-neutral-900">
        {document.title}
      </h1>
      <p className="mt-2.5 text-xs tabular-nums text-neutral-400">
        {documentUpdatedLabel(document.updatedAt)}
      </p>

      <div className="mt-section leading-loose">
        <DocumentBodyText body={document.body} />
      </div>

      {/* Hidden as a whole when there are no sources: an empty「出典」
          heading would claim the document has a trail it does not
          (`spec/pages/index.md#P-08`). */}
      {sourceMemos.length > 0 ? (
        <section
          aria-label="元になったメモ"
          className="mt-section border-t border-neutral-100 pt-lg"
        >
          <h2 className="text-xs font-semibold tracking-label text-neutral-600">
            出典
          </h2>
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
 * A soft-deleted memo keeps its place — the trail still reads — but leads
 * nowhere and says so, which is why it is drawn as a `<div>` and not a
 * disabled link. A hard-deleted one has no link left at all and never
 * reaches this list.
 */
function SourceMemoRow({ source }: { source: SourceMemoView }) {
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-medium tabular-nums tracking-label text-neutral-400">
          {sourcePostedLabel(source.postedAt)}
        </span>
        <span
          className={`mt-1.5 line-clamp-2 text-base leading-relaxed wrap-break-word ${
            source.deleted ? "text-neutral-400" : "text-neutral-700"
          }`}
        >
          {source.deleted ? "削除済みのメモ" : source.snippet}
        </span>
      </span>
      <JumpIcon muted={source.deleted} />
    </>
  );

  if (source.deleted) {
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
