import { describe, expect, it } from "vitest";
import { decodeTcString, encodeTcString } from "./tcfString";

describe("TC string core segment", () => {
  it("round-trips purpose consents", () => {
    const encoded = encodeTcString({ 1: true, 3: true, 9: true, 2: false }, { now: new Date("2026-01-15T10:00:00Z") });
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    const decoded = decodeTcString(encoded);
    expect(decoded.version).toBe(2);
    expect(decoded.cmpId).toBe(999);
    expect(decoded.language).toBe("EN");
    expect(decoded.created).toBe("2026-01-15T10:00:00.000Z");
    expect(decoded.purposeConsents[1]).toBe(true);
    expect(decoded.purposeConsents[3]).toBe(true);
    expect(decoded.purposeConsents[9]).toBe(true);
    expect(decoded.purposeConsents[2]).toBe(false);
    expect(decoded.purposeConsents[24]).toBe(false);
  });

  it("decodes the first segment of a full TC string", () => {
    const core = encodeTcString({ 7: true });
    const decoded = decodeTcString(`${core}.vendorstuff`);
    expect(decoded.purposeConsents[7]).toBe(true);
  });

  it("rejects garbage and wrong version", () => {
    expect(() => decodeTcString("")).toThrow();
    expect(() => decodeTcString("!!!not-base64!!!")).toThrow();
    const v1 = "B" + encodeTcString({ 1: true }).slice(1); // first char encodes version bits: C=2 -> B=1
    expect(() => decodeTcString(v1)).toThrow(/version/);
  });
});
