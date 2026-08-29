import type { SourceMemoView } from "@repo/core/application/knowledge/view";
import type { SourceDocumentView } from "@repo/core/application/memo/view";
import { DISPLAY_TIME_ZONE, timeLabel } from "@/components/timeline/format";

/**
 * How the document screens render instants, and how one step of the
 * memo⇄document trail reads.
 *
 * The zone comes from the timeline's formatters rather than from a second
 * copy of it: the two screens link into each other, so a memo must not be
 * read one way here and another there.
 *
 * Both directions of the trail are shaped here for the same reason. They
 * answer one question — does this step still lead anywhere — from two
 * views that spell the answer differently (`deleted` on the memo side,
 * `isTrashed` on the document side), and reading the wrong field turns a
 * dead step back into a live link with nothing to catch it. Deciding it
 * here rather than inside the JSX is what lets it be tested without a DOM.
 */
const DAY_LABEL = new Intl.DateTimeFormat("ja-JP", {
  timeZone: DISPLAY_TIME_ZONE,
  year: "numeric",
  month: "long",
  day: "numeric",
});

/** 「2026年7月20日 12:42 PM 更新」— when the document was last written to. */
export function documentUpdatedLabel(at: Date): string {
  return `${DAY_LABEL.format(at)} ${timeLabel(at)} 更新`;
}

/** 「2026年7月20日 12:30 PM」— when a source memo was posted. */
export function sourcePostedLabel(at: Date): string {
  return `${DAY_LABEL.format(at)} ${timeLabel(at)}`;
}

/**
 * One step of the memo⇄document trail: whether it leads anywhere, and
 * what it reads as.
 *
 * A soft-deleted target is `"static"` — drawn as a plain element rather
 * than a disabled link, so the trail still reads while leading nowhere.
 * A hard-deleted one never reaches either list at all.
 */
export type TrailStep = Readonly<{
  kind: "link" | "static";
  label: string;
}>;

/** A memo this document was written from (P-08). */
export function sourceMemoStep(source: SourceMemoView): TrailStep {
  return source.deleted
    ? { kind: "static", label: "削除済みのメモ" }
    : { kind: "link", label: source.snippet };
}

/** A document this memo was used as a source for (S-TL-07). */
export function sourceDocumentStep(document: SourceDocumentView): TrailStep {
  return document.isTrashed
    ? { kind: "static", label: "削除済みのドキュメント" }
    : { kind: "link", label: document.title };
}

/**
 * Whether a trail area is drawn at all.
 *
 * An empty「出典」heading would claim the document has a trail it does not
 * (`spec/pages/index.md#P-08`), and an empty row of document pills would
 * do the same to a memo nothing points at, so both hide the area whole
 * rather than showing it empty.
 */
export function selectTrailSection(count: number): "list" | "hidden" {
  return count > 0 ? "list" : "hidden";
}
