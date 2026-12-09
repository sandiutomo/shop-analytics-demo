import { describe, expect, it } from "vitest";
import { DEMO_SCRIPTS, parseCoachState, scriptConfigPayload } from "@/lib/demoScripts";
import { DEMO_USER_ID } from "@/lib/presets";

describe("demo scripts", () => {
  it("ships exactly the three presenter scripts with unique ids", () => {
    expect(DEMO_SCRIPTS.map((s) => s.id)).toEqual(["consent-denied", "adblock-loss", "replay-stack"]);
  });

  it("every script has coach steps with a dock panel or scroll target to highlight", () => {
    for (const script of DEMO_SCRIPTS) {
      expect(script.steps.length).toBeGreaterThanOrEqual(3);
      for (const step of script.steps) {
        expect(step.title && step.body).toBeTruthy();
      }
      const highlighted = script.steps.filter((s) => s.dockPanel || s.scrollTestId);
      expect(highlighted.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("consent-denied preset is reject-all with Google + held vendors", () => {
    const script = DEMO_SCRIPTS.find((s) => s.id === "consent-denied")!;
    expect(script.consent).toEqual({ necessary: true, analytics: false, advertising: false, personalization: false });
    expect(script.blocked).toEqual([]);
    expect(script.platforms.map((p) => p.platform)).toEqual(["ga4", "mixpanel", "fbpixel"]);
  });

  it("adblock preset grants consent but blocks Meta + TikTok", () => {
    const script = DEMO_SCRIPTS.find((s) => s.id === "adblock-loss")!;
    expect(script.consent.analytics && script.consent.advertising).toBe(true);
    expect(script.blocked).toEqual(["fbpixel", "tiktok"]);
  });

  it("replay preset enables 3+ replay tools so the conflict warning fires", () => {
    const script = DEMO_SCRIPTS.find((s) => s.id === "replay-stack")!;
    const replayOn = script.platforms.filter((p) => p.session_replay && (p.replay_sample ?? 100) > 0);
    expect(replayOn.length).toBeGreaterThanOrEqual(3);
    expect(script.startPath).toBe("/");
  });

  it("config payload keeps user_id as the leading row and no duplicate platforms", () => {
    for (const script of DEMO_SCRIPTS) {
      const payload = scriptConfigPayload(script);
      expect(payload.user_properties[0]).toEqual({ key: "user_id", value: DEMO_USER_ID });
      const names = payload.platforms.map((p) => p.platform);
      expect(new Set(names).size).toBe(names.length);
      expect(payload.require_consent).toBe(true);
    }
  });
});

describe("parseCoachState", () => {
  it("round-trips a valid state and clamps the step index", () => {
    expect(parseCoachState(JSON.stringify({ scriptId: "adblock-loss", stepIndex: 1 }))).toEqual({
      scriptId: "adblock-loss",
      stepIndex: 1,
    });
    expect(parseCoachState(JSON.stringify({ scriptId: "adblock-loss", stepIndex: 99 }))?.stepIndex).toBe(2);
    expect(parseCoachState(JSON.stringify({ scriptId: "adblock-loss" }))?.stepIndex).toBe(0);
  });

  it("rejects junk", () => {
    expect(parseCoachState(null)).toBeNull();
    expect(parseCoachState("not json")).toBeNull();
    expect(parseCoachState(JSON.stringify({ scriptId: "nope", stepIndex: 0 }))).toBeNull();
  });
});
