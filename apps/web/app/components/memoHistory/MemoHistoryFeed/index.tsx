import { isNotFoundError } from "@repo/core/application/errors";
import type { ListMemoRevisionsOutput } from "@repo/core/application/memo/listMemoRevisions";
import { cache } from "react";
import { HistoryBoard } from "@/components/memoHistory/HistoryBoard";
import { TextLink } from "@/components/ui/TextLink";
import { requireUserId } from "@/presentation/currentUser";
import { guardStreamedRender } from "@/presentation/errorResponseMiddleware";
import { serverData } from "@/presentation/serverAction";

const loadRevisions = cache(
  serverData(
    () => import("@repo/core/application/memo/listMemoRevisions"),
    async (
      { container },
      { listMemoRevisions },
      userId: string,
      memoId: string,
    ) => listMemoRevisions({ container, input: { userId, memoId } }),
  ),
);

/**
 * The history screen's data, fetched on the server and handed to the
 * island that owns the comparison from there on.
 *
 * **"The memo is not there" is a state of this screen, not a failure of
 * it** (`spec/pages/index.md` #P-05): a hard-deleted memo and a
 * hand-edited id both land on the same sentence plus a way back to the
 * timeline, so the usecase's `NotFoundError` is caught here rather than
 * being allowed to replace the whole screen with the shell's error
 * surface. The catch is narrowed to that one kind and everything else
 * travels on — a storage failure must not be reported as a missing memo.
 *
 * A memo in the trash is **not** one of those cases: its history reads
 * normally, which is what makes this screen reachable from the trash.
 *
 * This leaf is streamed, so it renders outside `errorResponseMiddleware`
 * and carries its own guard, `requireUserId` included.
 */
export async function MemoHistoryFeed({ memoId }: { memoId: string }) {
  const history = await guardStreamedRender(
    async (): Promise<ListMemoRevisionsOutput | null> => {
      const userId = await requireUserId();
      try {
        return await loadRevisions(userId, memoId);
      } catch (error) {
        if (isNotFoundError(error)) return null;
        throw error;
      }
    },
  );

  if (history === null) return <MemoNotFound />;

  return (
    <HistoryBoard
      memoId={history.memoId}
      latestRevisionNumber={history.latestRevisionNumber}
      revisions={history.revisions}
    />
  );
}

function MemoNotFound() {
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
