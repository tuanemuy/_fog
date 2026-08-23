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

const ROW = "flex items-center justify-between gap-md py-row";

/**
 * The login methods this account actually holds, in the order the DTO
 * lists them.
 *
 * **`usableForLogin` decides it, not `kind`.** An SSO-only account carries
 * an email credential too — it reserves the address across auth methods
 * without being a way in — so filtering by kind alone would claim a
 * password login that does not exist. The authority is the domain; this
 * projection is the second of two barriers, never the first.
 */
function loginMethodLabels(
  credentials: readonly {
    kind: "email" | "sso";
    label: string;
    usableForLogin: boolean;
  }[],
): readonly string[] {
  return credentials
    .filter((credential) => credential.usableForLogin)
    .map((credential) =>
      credential.kind === "email" ? PASSWORD_LOGIN_LABEL : credential.label,
    );
}

export async function CurrentUserPanel() {
  // This leaf is streamed, so it renders outside `errorResponseMiddleware`.
  const user = await guardStreamedRender(async () =>
    loadCurrentUser(await requireUserId()),
  );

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
          {loginMethodLabels(user.credentials).join("、")}
        </span>
      </div>
      <div className="border-t border-neutral-100 pt-lg">
        <LogoutButton />
      </div>
    </section>
  );
}
