import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PASSWORD_RESET_REQUESTED } from "../passwordResetRequested";

// The roster of `event.type` is enumerated in exactly one place,
// `spec/async/index.md`, and today it has one entry. This scan is the
// standing counterpart of the `jobs.kind` roster test: it keeps the
// enumeration from drifting between releases instead of only at the
// moment someone runs the acceptance grep by hand.
//
// Two things are asserted. The string itself lives in one module — an
// adapter that re-types it rather than importing the constant would move
// the definition point without anyone noticing — and the event types that
// were retired with their decoding machinery stay retired.
//
// Its limit: the scan reads source text, so it sees string literals in
// quotes and nothing else. A type assembled at runtime (a template
// literal, a concatenation) is invisible to it. Backticks are excluded on
// purpose — they are how prose in a JSDoc block names the type.

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "../../../../../..");
const DEFINITION_POINT = join(
  "packages",
  "core",
  "src",
  "domain",
  "identity",
  "passwordResetRequested.ts",
);

// Mirrors the roots the acceptance gate greps.
const SCAN_ROOTS = ["apps", "packages", "infra"];

const SKIPPED_DIRS = new Set([
  "node_modules",
  "dist",
  ".output",
  ".nitro",
  ".tanstack",
  ".wrangler",
  ".direnv",
  ".git",
]);

// This file necessarily spells out the strings it searches for, so it is
// the one source excluded from its own scan. A `.d.ts` declares names it
// does not own.
const SELF = resolve(HERE, "eventTypeRoster.test.ts");
const isScannedSource = (path: string): boolean => {
  if (path === SELF) return false;
  if (path.endsWith(".d.ts")) return false;
  return path.endsWith(".ts") || path.endsWith(".tsx");
};

const walk = (dir: string, out: string[]): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIPPED_DIRS.has(entry.name)) continue;
      walk(path, out);
    } else if (entry.isFile() && isScannedSource(path)) {
      out.push(path);
    }
  }
  return out;
};

const EVENT_TYPE_LITERAL = /["'](identity\.[A-Za-z0-9_.]+)["']/g;

// Retired with the `EventDecoder` machinery: three event types that never
// had a consumer, and the three functions that collected and rehydrated
// them.
const RETIRED = [
  "identity.userRegistered",
  "identity.passwordChanged",
  "identity.trashRetentionChanged",
  "EventDecoder",
  "attachEventIds",
  "collectEvents",
];

const sources = SCAN_ROOTS.flatMap((root) =>
  walk(join(REPO_ROOT, root), []),
).map((path) => ({
  path: relative(REPO_ROOT, path),
  text: readFileSync(path, "utf8"),
}));

describe("event.type roster", () => {
  // Guards the two checks below against passing vacuously if the layout
  // moves under them.
  it("scans both workspaces and the definition point itself", () => {
    const paths = sources.map((source) => source.path);
    expect(paths).toContain(DEFINITION_POINT);
    expect(paths.some((path) => path.startsWith(join("apps", "web")))).toBe(
      true,
    );
    expect(paths.some((path) => path.startsWith("infra"))).toBe(true);
  });

  it("holds every `event.type` literal in the one domain module", () => {
    const elsewhere = sources
      .filter(
        (source) =>
          source.path !== DEFINITION_POINT &&
          new RegExp(EVENT_TYPE_LITERAL.source).test(source.text),
      )
      .map((source) => source.path);
    expect(
      elsewhere,
      `Import the constant from ${DEFINITION_POINT} instead of restating the string`,
    ).toEqual([]);
  });

  it("declares exactly the enumerated types at that point", () => {
    const definition = sources.find(
      (source) => source.path === DEFINITION_POINT,
    );
    const found = [
      ...(definition?.text ?? "").matchAll(EVENT_TYPE_LITERAL),
    ].map(([, type]) => type);
    expect(found).toEqual([PASSWORD_RESET_REQUESTED]);
  });

  it("keeps the consumer-less types and their decoding machinery retired", () => {
    const revived = sources.flatMap((source) =>
      RETIRED.filter((name) => source.text.includes(name)).map(
        (name) => `${name} (${source.path})`,
      ),
    );
    expect(revived).toEqual([]);
  });
});
