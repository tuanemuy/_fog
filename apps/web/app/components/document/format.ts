import type { SourceMemoView } from "@repo/core/application/knowledge/view";
import {
  DISPLAY_TIME_ZONE,
  timeLabel,
  type TrailStep,
} from "@/components/timeline/format";

/**
 * How the document screens render instants, and how the memo end of the
 * memo⇄document trail reads.
 *
 * The zone and `TrailStep` both come from the timeline's formatters rather
 * than from a second copy of them: the two screens link into each other, so
 * a memo must not be read one way here and another there, and taking the
 * shape from there is what keeps the dependency one-way.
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
