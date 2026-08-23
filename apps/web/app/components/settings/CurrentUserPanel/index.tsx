import type { CredentialView } from "@repo/core/application/identity/view";
import { cache } from "react";
import { LogoutButton } from "@/components/settings/LogoutButton";
import { requireUserId } from "@/presentation/currentUser";
import { guardStreamedRender } from "@/presentation/errorResponseMiddleware";
import { serverData } from "@/presentation/serverAction";

const loadCurrentUser = cache(
  serverData(
    () => import("@repo/core/application/identity/getCurrentUser"),
    async ({ container }, { getCurrentUser }, userId: string) =>
      getCurrentUser({ container, input: { userId } }),
  ),
);

const PASSWORD_LOGIN_LABEL = "メールアドレスとパスワード";

const NO_LOGIN_METHOD_LABEL = "ログイン方法が設定されていません";

/**
 * Stands in for an SSO provider name that arrived empty. `CredentialRef`
 * pairs `label` with `kind` by convention only — neither the type nor
 * `reconstruct` rejects an empty provider name — so the view closes the
 * gap on its own rather than rendering a blank list element.
 */
const SSO_FALLBACK_LABEL = "外部サービス";

const ROW = "flex items-center justify-between gap-md py-row";

function loginMethodLabel(credential: CredentialView): string {
  switch (credential.kind) {
    case "email":
      return PASSWORD_LOGIN_LABEL;
    case "sso":
      return credential.label === "" ? SSO_FALLBACK_LABEL : credential.label;
    default: {
      const unhandled: never = credential.kind;
      return unhandled;
    }
  }
}

/**
 * The login methods this account actually holds, in the order the DTO
 * lists them, or `null` when it holds none.
 *
 * **`usableForLogin` decides it, not `kind`.** An SSO-only account carries
 * an email credential too — it reserves the address across auth methods
 * without being a way in — so filtering by kind alone would claim a
 * password login that does not exist. The authority is the domain; this
 * projection is the second of two barriers, never the first.
 *
 * The empty case is reachable: `User.reconstruct` admits a credential set
 * with no way in as a legitimate mid-saga state, so the caller renders a
 * sentence for it rather than an empty value.
 */
export function loginMethodLabels(
  credentials: readonly CredentialView[],
): readonly [string, ...string[]] | null {
  const [first, ...rest] = credentials
    .filter((credential) => credential.usableForLogin)
    .map(loginMethodLabel);
  return first === undefined ? null : [first, ...rest];
}

export async function CurrentUserPanel() {
  // This leaf is streamed, so it renders outside `errorResponseMiddleware`.
  const user = await guardStreamedRender(async () =>
    loadCurrentUser(await requireUserId()),
  );
  const loginMethods = loginMethodLabels(user.credentials);

  return (
    <section>
      <h2 className="text-xs font-semibold uppercase tracking-label text-neutral-600">
        アカウント
      </h2>
      <div className={`${ROW} mt-sm`}>
        <span className="text-sm font-medium">メールアドレス</span>
        <span className="min-w-0 truncate text-sm text-neutral-700">
          {user.email}
        </span>
      </div>
      <div className={`${ROW} border-t border-neutral-100`}>
        <span className="text-sm font-medium">認証方式</span>
        <span className="min-w-0 truncate text-sm text-neutral-700">
          {loginMethods === null
            ? NO_LOGIN_METHOD_LABEL
            : loginMethods.join("、")}
        </span>
      </div>
      <div className="border-t border-neutral-100 pt-lg">
        <LogoutButton />
      </div>
    </section>
  );
}
