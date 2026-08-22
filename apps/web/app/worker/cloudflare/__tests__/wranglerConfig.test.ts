import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DELIVERY_TUNING_DEFAULTS } from "@repo/core/application/delivery/tuning";
import { describe, expect, it } from "vitest";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const read = (name: string) => readFileSync(resolve(webRoot, name), "utf8");

function topLevelName(toml: string): string | null {
  return /^name = "(.+)"$/m.exec(toml)?.[1] ?? null;
}

function durableObjectScriptNames(toml: string): string[] {
  return [...toml.matchAll(/^script_name = "(.+)"$/gm)].map((m) => m[1] ?? "");
}

// `@cloudflare/vite-plugin` resolves a cross-Worker Durable Object
// binding by looking `script_name` up among the Worker names it knows,
// and **does nothing at all when the lookup misses** — no error at config
// load, no warning, just a binding that is never created. The only way
// that mismatch shows at runtime is by calling a DO stub, which the top
// page never does. The preview check makes one real round trip; this
// suite closes the same hole statically, and it catches the deployed
// stages too, which no local round trip reaches.
describe("request and state Worker configs agree on the script name", () => {
  const pairs: ReadonlyArray<readonly [string, string, string]> = [
    ["local", "wrangler.toml", "wrangler.state.toml"],
    [
      "staging template",
      "wrangler.staging.toml.tpl",
      "wrangler.state.staging.toml.tpl",
    ],
    [
      "production template",
      "wrangler.production.toml.tpl",
      "wrangler.state.production.toml.tpl",
    ],
  ];

  it.each(pairs)("%s", (_label, requestFile, stateFile) => {
    const stateName = topLevelName(read(stateFile));
    expect(stateName).not.toBeNull();

    const scriptNames = durableObjectScriptNames(read(requestFile));
    // Two namespaces, one per Durable Object class.
    expect(scriptNames).toHaveLength(2);
    for (const scriptName of scriptNames) {
      expect(scriptName).toBe(stateName);
    }
  });

  it("declares both Durable Object classes in every state config", () => {
    for (const file of [
      "wrangler.state.toml",
      "wrangler.state.staging.toml.tpl",
      "wrangler.state.production.toml.tpl",
    ]) {
      const toml = read(file);
      expect(toml).toContain('"UserDataDurableObject"');
      expect(toml).toContain('"IdentityDirectoryDurableObject"');
    }
  });
});

// The two values that make "burn through the retries, then the DLQ" real
// live in the request Worker's config, and the delivery tuning carries
// them as declared values the constraint checks run against. They sat in
// the `[env.consumer]` block that this Issue deleted, so they are exactly
// the kind of value a restructure drops silently.
describe("queue consumer config matches the declared delivery tuning", () => {
  it.each([
    "wrangler.toml",
    "wrangler.staging.toml.tpl",
    "wrangler.production.toml.tpl",
  ])("%s", (file) => {
    const toml = read(file);
    const retries = [...toml.matchAll(/^max_retries = (\d+)$/gm)].map((m) =>
      Number(m[1]),
    );
    expect(retries).toEqual([
      DELIVERY_TUNING_DEFAULTS.eventsMaxRetries,
      DELIVERY_TUNING_DEFAULTS.dlqMaxRetries,
    ]);
    // Without a dead-letter target the retries simply stop, and the
    // DLQ half of the delivery contract disappears.
    expect(toml).toMatch(/^dead_letter_queue = /m);
  });
});
