import "@tanstack/react-start/server-only";

import { getContainer } from "@repo/core/application/di/containerStore";
import { isSystemError, SystemErrorCode } from "@repo/core/application/errors";
import type { IdentityGateway } from "@repo/core/application/identity/gateway";
import type { AccountStateView } from "@repo/core/application/identity/rpc";
import { redirect } from "@tanstack/react-router";
import { getRequestUrl, setResponseHeader } from "@tanstack/react-start/server";
import { cache } from "react";
import { toSafeRedirect } from "./redirectSearch";
import { endSession, readSessionToken } from "./session";

/**
 * Authentication helpers for server components and server functions.
 *
 * `getCurrentUserId` is the escape hatch of hitting `getContainer()`
 * directly: two port calls and the revocation rule that joins them, with
 * no usecase module. It sits here rather than inward because
 * `requireUserId` below is the authoritative guard every server execution
 * point calls for itself, and because `react.cache` — a presentation-side
 * fold — is what holds the account read to once per request.
 */

/**
 * Who the request is from, or nobody.
 *
 * **Three ways to be refused, and the caller cannot tell them apart.** The
 * signature and the expiry are the codec's; the second is the session
 * generation, compared against the account's own — the sole authority on
 * revocation, so that a password change, a completed reset, an unlinked
 * SSO credential or a withdrawal ends the sessions opened before it; the
 * third is a token naming an account that is not there. All three answer
 * `null`, because saying *why* a token was refused tells the holder what
 * has happened to the account behind it — and because a session that
 * cannot name an account is a session, not a fault.
 *
 * **Limit: no guard reads `status` today, this check included** —
 * `sessionEpoch` is the only authority on expiry, so `deleting` /
 * `deleted` stop neither login, nor session validation, nor the issue of a
 * fresh session, until the withdrawal saga and the callers of
 * `AccountStore.beginDeletion` arrive (#74).
 *
 * An account that is not there arrives as `SystemError(NOT_INITIALIZED)`:
 * the User Data DO's gate refuses an object it never initialised without
 * reading or writing a row, and {@link readAccountState} turns that
 * refusal into "nobody". The translation is on this side of the RPC, so
 * the gate's own rule is untouched — no other `SystemError` is folded.
 *
 * **The generation is read on every request and never cached.** A cache
 * here is exactly a window in which a revoked session still works;
 * `react.cache` folds the read to once per request, which is the most
 * that can be done without reopening that window.
 */
export const getCurrentUserId = cache(async (): Promise<string | null> => {
  const token = readSessionToken();
  if (token === null) return null;
  const container = await getContainer();
  const verified = await container.sessionCodec.verify(
    token,
    container.clock.now(),
  );
  if (verified === null) return null;

  const account = await readAccountState(
    container.identityGateway,
    verified.userId,
  );
  if (account === null) return null;
  if (account.sessionEpoch > verified.sessionEpoch) return null;
  return verified.userId;
});

async function readAccountState(
  gateway: IdentityGateway,
  userId: string,
): Promise<AccountStateView | null> {
  try {
    return await gateway.readAccountState(userId);
  } catch (error) {
    if (isSystemError(error) && error.code === SystemErrorCode.NotInitialized) {
      return null;
    }
    throw error;
  }
}

/**
 * The authoritative guard. Every server execution point that reads
 * protected data calls this itself — `_app.tsx`'s `beforeLoad` is a
 * navigation courtesy that runs in the browser on client-side
 * transitions, so passing through it proves nothing.
 */
export async function requireUserId(): Promise<string> {
  const userId = await getCurrentUserId();
  if (userId !== null) {
    // Belt to `noStoreMiddleware`'s braces. This alone does NOT cover a
    // per-fragment streaming route: there the guard runs inside the RSC
    // render, after the response headers were settled. Anything that returns
    // protected data must also carry `noStoreMiddleware`.
    setResponseHeader("cache-control", "no-store, private");
    return userId;
  }

  // Unconditional, and that is what keeps the three refusals
  // indistinguishable: whichever one it was, that token will never pass
  // again. Limit: this is not where a dead cookie is usually met — under
  // `_app` the `beforeLoad` calls `readAuthStateFn`, which turns back to
  // `/login` first and never touches the cookie, so what reaches here is a
  // server-function call or an expiry that raced a request already past
  // `beforeLoad`.
  endSession();

  // `getRequestUrl()` is whatever URL is being served, which for a server
  // function is `/_serverFn/...` — never a place to send a signed-in user
  // back to. `toSafeRedirect` drops those, leaving the default landing page.
  const url = getRequestUrl();
  const from = toSafeRedirect(`${url.pathname}${url.search}`);
  throw redirect({
    to: "/login",
    search: from === undefined ? {} : { redirect: from },
  });
}
