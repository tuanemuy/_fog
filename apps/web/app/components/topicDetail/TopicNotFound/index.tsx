import { TextLink } from "@/components/ui/TextLink";

/**
 * "The topic is not there" — a state of the detail screen (P-07), not a
 * failure of it.
 *
 * It stands on its own rather than inside `TopicDetailFeed` because the two
 * ways to reach it sit on opposite sides of the server-function boundary:
 * the feed draws it for a `NotFoundError` from the read, and the route draws
 * it for an id the transport boundary would reject before any read runs. The
 * feed is only ever reached through a dynamic `import()` inside the server
 * function, so importing it from the route to share this would pull the
 * whole fragment into the client bundle.
 */
export function TopicNotFound() {
  return (
    <div className="py-2xl text-center">
      <p className="text-base text-neutral-600">
        トピックが見つかりませんでした
      </p>
      <p className="mt-sm text-sm text-neutral-500">
        削除されたか、URL が正しくない可能性があります。
      </p>
      <p className="mt-md text-sm">
        <TextLink to="/topics">トピック一覧へ戻る</TextLink>
      </p>
    </div>
  );
}
