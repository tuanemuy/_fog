/**
 * What the send-materials RPC needs in order to answer `send`.
 *
 * Both fields cross the DO boundary as the RPC response and are
 * persisted nowhere. The guarantee is "never written down", not "never
 * leaves the DO" — the recipient and the raw token do leave, for the
 * duration of one delivery, and what stays inside is the decryption and
 * HMAC-derivation keys.
 */
export type ResetMailMaterial = Readonly<{
  to: string;
  resetToken: string;
}>;

/**
 * The seam between the delivery machinery (#51) and the tables that hold
 * the material (#12).
 *
 * **Contract, fixed here so the implementation cannot widen it:** the
 * source returns material only when the token is inside its TTL, has not
 * been consumed, and has not been superseded by a newer issuance. Any
 * other situation — unregistered address, SSO-only credential, consumed,
 * expired, superseded — returns `null`, and the RPC turns every one of
 * them into the same empty `nothing-to-send`. The reason is never
 * reported: the response reaches consumer logs and the DLQ, so a reason
 * would turn it into an enumeration oracle.
 *
 * `tokenId` is read from the outbox row's own payload; it is never an
 * argument of the RPC. It is generated independently of whether a
 * deliverable address exists, so its presence discloses nothing.
 */
export interface ResetMailMaterialSource {
  resolve(tokenId: string): ResetMailMaterial | null;
}

/**
 * The production source until #12 lands: no table exists to resolve
 * against, so every lookup is "nothing to send". This is a real
 * implementation of the contract, not a stub with a TODO — with no token
 * table there is genuinely no material.
 */
export const EmptyResetMailMaterialSource: ResetMailMaterialSource = {
  resolve: () => null,
};

/**
 * Derives the key handed to the mail provider, deterministically from
 * `event.id`.
 *
 * The derivation key lives in the DO and is one of the three keys that
 * never leave it, so the consumer can neither derive the value nor hold
 * the key: it receives the finished key in the `send` response and passes
 * it straight through. Determinism is what makes a redelivery of the same
 * event produce the same key, which is how the provider suppresses the
 * duplicate.
 *
 * It is not a column on any table — nobody would read it there.
 */
export async function deriveProviderIdempotencyKey(
  derivationKey: string,
  eventId: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(derivationKey),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(eventId),
  );
  return base64Url(new Uint8Array(signature));
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
