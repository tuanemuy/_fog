import type { ActorView } from "@repo/core/application/memo/view";
import { dayLabel, timeLabel } from "@/components/timeline/format";

/**
 * How the history screen names a revision's author and instant.
 *
 * The instant is formatted through the timeline's formatters so both
 * screens read the same day in the same zone — a memo posted at 00:30 must
 * not sit under one date in the list and carry another in its history.
 */

/**
 * Who a revision records, as a reader sees it.
 *
 * **"あなた" is written here and nowhere below.** `ActorView`'s human
 * variant carries no name on purpose — a `UserActor` has an id and nothing
 * printable — so naming the reader is the screen's, and only this screen
 * knows the history it is showing is the reader's own. An AI client is
 * named by the snapshot taken when it wrote, which is what keeps a revoked
 * connection legible in the history.
 */
export function actorLabel(actor: ActorView): string {
  return actor.kind === "user" ? "あなた" : actor.clientName;
}

export function revisionTimeLabel(at: Date): string {
  return `${dayLabel(at)} ${timeLabel(at)}`;
}

/** The revision's own name, used in labels a confirmation depends on. */
export function revisionLabel(revisionNumber: number): string {
  return `第${revisionNumber}版`;
}
