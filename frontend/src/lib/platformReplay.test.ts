import { describe, expect, it } from "vitest";
import { REPLAY_STOPS, snapReplaySample } from "@/lib/platformReplay";

describe("session replay slider stops", () => {
  it("predefines 0 (off), 25, 50 and 100", () => {
    expect([...REPLAY_STOPS]).toEqual([0, 25, 50, 100]);
  });

  it("snaps values to the nearest stop, ties upward", () => {
    expect(snapReplaySample(0)).toBe(0);
    expect(snapReplaySample(10)).toBe(0);
    expect(snapReplaySample(13)).toBe(25);
    expect(snapReplaySample(37)).toBe(25);
    expect(snapReplaySample(38)).toBe(50);
    expect(snapReplaySample(75)).toBe(100);
    expect(snapReplaySample(100)).toBe(100);
  });

  it("clamps out-of-range and non-finite values", () => {
    expect(snapReplaySample(-20)).toBe(0);
    expect(snapReplaySample(140)).toBe(100);
    expect(snapReplaySample(Number.NaN)).toBe(0);
  });
});
