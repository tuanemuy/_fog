/**
 * Canonical JSON form used as the value of `jobs.payload_digest` and
 * `operations.payload_digest`.
 *
 * **No hash is applied — the column stores the canonical string itself.**
 * `crypto.subtle.digest` is asynchronous, and both writers run inside a
 * fully synchronous `transactionSync`; neither making the unit of work
 * asynchronous nor pushing the derivation onto the caller is acceptable,
 * so the derivation has to close synchronously. `spec/database/index.md`
 * only asks that a differing payload for the same key be detected, and
 * says nothing about cryptographic strength.
 *
 * Normalisation: object keys sorted ascending by Unicode code point,
 * recursively; array order preserved; keys whose value is `undefined`
 * dropped (`JSON.stringify` drops them anyway, and doing it explicitly
 * keeps the rule readable).
 *
 * **Consequence 1 — no collisions exist.** Because the column holds the
 * canonical form itself rather than a digest of it, the failure mode a
 * non-cryptographic hash would have ("a difference is missed, so no
 * `ConflictError` is raised") cannot occur.
 *
 * **Consequence 2 — the price is paid in storage,** which counts against
 * the DO's 10 GB cap. A `jobs` row is heavier by one copy of its payload.
 * Payloads are small values such as target locators and carry neither PII
 * nor a secret, so this adds no new exposure surface.
 *
 * **The effect on statement size is asymmetric between the two tables.**
 * `jobs` binds `payload` and `payload_digest` in the same INSERT, so one
 * statement doubles in size and the ceiling that breaks first is the
 * 100 KB per statement limit, not the 2 MB per row limit. `operations`
 * has no `payload` column and binds only the digest, so nothing doubles —
 * but the canonical form stays for the whole life of the row.
 *
 * **The scopes differ too.** For `jobs` the comparison applies only to
 * the runnable set (`status IN ('pending','running')`); the column
 * definition of `operations.payload_digest` carries no state qualifier,
 * so "a different payload for the same `operation_id` is a
 * `ConflictError`" holds for the whole life of that row.
 */
export function canonicalPayloadDigest(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

// `Array.prototype.sort`'s default comparator orders by UTF-16 code
// unit, which disagrees with code-point order for surrogate pairs.
// Iterating the string yields code points, so comparing those arrays
// implements the documented rule exactly.
function byCodePoint(a: string, b: string): number {
  const left = [...a];
  const right = [...b];
  const shared = Math.min(left.length, right.length);
  for (let i = 0; i < shared; i += 1) {
    const l = left[i]?.codePointAt(0) ?? 0;
    const r = right[i]?.codePointAt(0) ?? 0;
    if (l !== r) return l - r;
  }
  return left.length - right.length;
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value === null || typeof value !== "object") return value;
  const source = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(source).sort(byCodePoint)) {
    const entry = source[key];
    if (entry === undefined) continue;
    sorted[key] = canonicalize(entry);
  }
  return sorted;
}
