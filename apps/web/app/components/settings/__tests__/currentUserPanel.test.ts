import type { CredentialView } from "@repo/core/application/identity/view";
import { describe, expect, it } from "vitest";
import { loginMethodLabels } from "../CurrentUserPanel";

// `usableForLogin` is what decides whether a credential is a way in;
// `kind` is not. An SSO-only account holds an email credential to reserve
// the address, so a kind-based projection would name a password login the
// account cannot perform. Nothing here needs a DOM.

function credential(overrides: Partial<CredentialView>): CredentialView {
  return {
    credentialId: "01890000-0000-7000-8000-000000000000",
    kind: "email",
    label: "",
    usableForLogin: true,
    ...overrides,
  };
}

describe("loginMethodLabels", () => {
  it("names the password login for an email-only account", () => {
    expect(loginMethodLabels([credential({})])).toEqual([
      "メールアドレスとパスワード",
    ]);
  });

  it("names only the provider for an SSO-only account", () => {
    const labels = loginMethodLabels([
      credential({ kind: "email", usableForLogin: false }),
      credential({ kind: "sso", label: "Google" }),
    ]);

    expect(labels).toEqual(["Google"]);
    expect(labels).not.toContain("メールアドレスとパスワード");
  });

  it("keeps the DTO order when both are ways in", () => {
    expect(
      loginMethodLabels([
        credential({ kind: "sso", label: "Google" }),
        credential({ kind: "email" }),
      ]),
    ).toEqual(["Google", "メールアドレスとパスワード"]);
  });

  it("reports no login method when nothing is usable for login", () => {
    expect(
      loginMethodLabels([
        credential({ kind: "email", usableForLogin: false }),
        credential({ kind: "sso", label: "Google", usableForLogin: false }),
      ]),
    ).toBeNull();
  });

  it("reports no login method for an empty credential set", () => {
    expect(loginMethodLabels([])).toBeNull();
  });

  // `CredentialRef.label` is unchecked at every layer, so an SSO row can
  // arrive with an empty provider name; the joined list must not gain a
  // blank element from it.
  it("falls back to a generic name for an empty SSO provider name", () => {
    expect(loginMethodLabels([credential({ kind: "sso", label: "" })])).toEqual(
      ["外部サービス"],
    );
  });
});
