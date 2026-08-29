import { TextLink } from "@/components/ui/TextLink";

/**
 * "The memo is not there" — a state of the history screen (P-05), not a
 * failure of it.
 *
 * It stands on its own rather than inside `MemoHistoryFeed` because the two
 * ways to reach it sit on opposite sides of the server-function boundary:
 * the feed draws it for a `NotFoundError` from the read, and the route draws
 * it for an id the transport boundary would reject before any read runs. The
 * feed is only ever reached through a dynamic `import()` inside the server
 * function, so importing it from the route to share this would pull the whole
 * fragment into the client bundle.
 */
export function MemoNotFound() {
  return (
    <div className="py-2xl text-center">
      <p className="text-base text-neutral-600">メモが見つかりませんでした</p>
      <p className="mt-sm text-sm text-neutral-500">
        完全に削除されたか、URL が正しくない可能性があります。
      </p>
      <p className="mt-md text-sm">
        <TextLink to="/">タイムラインへ戻る</TextLink>
      </p>
    </div>
  );
}
