import { describe, expect, it } from "vitest";
import {
  NO_SELECTION,
  nextSelection,
  selectedPair,
  selectionRole,
} from "../selection";

describe("nextSelection", () => {
  it("takes the first pick as the base", () => {
    expect(nextSelection(NO_SELECTION, 3)).toEqual([3]);
  });

  it("takes the second pick as the target, keeping the order", () => {
    expect(nextSelection([3], 1)).toEqual([3, 1]);
  });

  it("clears a revision that is picked again", () => {
    expect(nextSelection([3, 1], 3)).toEqual([1]);
    expect(nextSelection([3], 3)).toEqual([]);
  });

  // Without this a reader has to deselect twice before comparing anything
  // else, which is what P-05's「選び直すと切り替わる」rules out.
  it("starts a new pair from a third pick", () => {
    expect(nextSelection([3, 1], 2)).toEqual([2]);
  });
});

describe("selectionRole", () => {
  it("names the two sides apart", () => {
    expect(selectionRole([3, 1], 3)).toBe("比較元");
    expect(selectionRole([3, 1], 1)).toBe("比較先");
  });

  it("answers null for a revision that is not picked", () => {
    expect(selectionRole([3, 1], 2)).toBeNull();
    expect(selectionRole(NO_SELECTION, 3)).toBeNull();
  });
});

describe("selectedPair", () => {
  it("answers nothing until both sides are picked", () => {
    expect(selectedPair(NO_SELECTION)).toBeNull();
    expect(selectedPair([3])).toBeNull();
  });

  it("answers the pair in the order it was picked", () => {
    expect(selectedPair([3, 1])).toEqual({ base: 3, target: 1 });
  });
});
