import { describe, expect, it } from "vitest";
import { actorLabel, revisionLabel, revisionTimeLabel } from "../format";

describe("actorLabel", () => {
  it("names the reader for a human revision", () => {
    expect(actorLabel({ kind: "user" })).toBe("あなた");
  });

  // The snapshot taken when the revision was written, so a connection
  // renamed or revoked later still reads the way it did.
  it("names the AI client that wrote it", () => {
    expect(actorLabel({ kind: "aiClient", clientName: "Claude Code" })).toBe(
      "Claude Code",
    );
  });
});

describe("revisionTimeLabel", () => {
  // The display zone is Asia/Tokyo, fixed rather than the viewer's, so
  // the server render and the hydration agree — an instant 30 minutes
  // past UTC midnight belongs to the following day here.
  it("reads the instant in the display zone", () => {
    expect(revisionTimeLabel(new Date("2026-07-20T03:31:00.000Z"))).toBe(
      "2026年7月20日 12:31 PM",
    );
  });

  it("carries an instant into the next day where the zone does", () => {
    expect(revisionTimeLabel(new Date("2026-07-20T15:30:00.000Z"))).toBe(
      "2026年7月21日 12:30 AM",
    );
  });
});

describe("revisionLabel", () => {
  it("names a revision by its number", () => {
    expect(revisionLabel(4)).toBe("第4版");
  });
});
