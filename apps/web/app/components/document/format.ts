import type { SourceMemoView } from "@repo/core/application/knowledge/view";
import {
  dayLabel,
  type TrailStep,
  timeLabel,
} from "@/components/timeline/format";

/**
 * How the document screens render instants, and how the memo end of the
 * memo⇄document trail reads.
 *
 * The formatters and `TrailStep` both come from the timeline rather than
 * from a second copy of them: the two screens link into each other, so a
 * memo must not be read one way here and another there, and taking them
 * from there is what keeps the dependency one-way.
 *
 * 「2026年7月20日 12:42 PM 更新」— when the document was last written to.
 */
export function documentUpdatedLabel(at: Date): string {
  return `${dayLabel(at)} ${timeLabel(at)} 更新`;
}

/** 「2026年7月20日 12:30 PM」— when a source memo was posted. */
export function sourcePostedLabel(at: Date): string {
  return `${dayLabel(at)} ${timeLabel(at)}`;
}

/**
 * A memo this document was written from (P-08).
 *
 * The memo side spells "no longer reachable" as `deleted` where the
 * document side spells it `isTrashed` (`sourceDocumentStep`), and reading
 * the wrong field would turn a dead step back into a live link with nothing
 * to catch it.
 */
export function sourceMemoStep(source: SourceMemoView): TrailStep {
  return source.deleted
    ? { kind: "static", label: "削除済みのメモ" }
    : { kind: "link", label: source.snippet };
}
