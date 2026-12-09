/**
 * Minimal TCF v2 TC-string CORE segment encode/decode for teaching.
 * Layout (bits, MSB-first): version 6 · created 36 · lastUpdated 36 ·
 * cmpId 12 · cmpVersion 12 · consentScreen 6 · language 12 ·
 * vendorListVersion 12 · tcfPolicyVersion 6 · isServiceSpecific 1 ·
 * useNonStandardStacks 1 · specialFeatureOptins 12 · purposeConsents 24 ·
 * purposeLegitimateInterests 24 · publisherRestrictionsLength 12.
 * Vendor/disclosed-vendor segments are not produced; decoding reads the
 * first segment of a full TC string. Not IAB-certified tooling.
 */

export const DEMO_CMP_ID = 999;

export interface DecodedTcString {
  version: number;
  created: string;
  lastUpdated: string;
  cmpId: number;
  cmpVersion: number;
  consentScreen: number;
  language: string;
  vendorListVersion: number;
  tcfPolicyVersion: number;
  isServiceSpecific: boolean;
  purposeConsents: Record<number, boolean>;
  specialFeatureOptins: number[];
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function bytesToBase64Url(bytes: number[]): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]; const b = bytes[i + 1] ?? 0; const c = bytes[i + 2] ?? 0;
    out += ALPHABET[a >> 2];
    out += ALPHABET[((a & 3) << 4) | (b >> 4)];
    if (i + 1 < bytes.length) out += ALPHABET[((b & 15) << 2) | (c >> 6)];
    if (i + 2 < bytes.length) out += ALPHABET[c & 63];
  }
  return out;
}

function base64UrlToBytes(segment: string): number[] {
  const clean = segment.replace(/=+$/, "");
  const bytes: number[] = [];
  let acc = 0; let accBits = 0;
  for (const ch of clean) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) throw new Error(`Invalid base64url character: ${ch}`);
    acc = (acc << 6) | v; accBits += 6;
    if (accBits >= 8) { accBits -= 8; bytes.push((acc >> accBits) & 0xff); }
  }
  return bytes;
}

class BitWriter {
  bits: number[] = [];
  write(value: number, length: number) {
    for (let i = length - 1; i >= 0; i--) this.bits.push(Math.floor(value / 2 ** i) % 2);
  }
  writeBool(v: boolean) { this.bits.push(v ? 1 : 0); }
  toBytes(): number[] {
    const bits = [...this.bits];
    while (bits.length % 8) bits.push(0);
    const bytes: number[] = [];
    for (let i = 0; i < bits.length; i += 8) bytes.push(bits.slice(i, i + 8).reduce((n, b) => (n << 1) | b, 0));
    return bytes;
  }
}

class BitReader {
  private pos = 0;
  private readonly bytes: number[];
  constructor(bytes: number[]) { this.bytes = bytes; }
  read(length: number): number {
    let v = 0;
    for (let i = 0; i < length; i++) {
      const byte = this.bytes[Math.floor(this.pos / 8)];
      if (byte === undefined) throw new Error("TC string ends unexpectedly");
      v = v * 2 + ((byte >> (7 - (this.pos % 8))) & 1);
      this.pos++;
    }
    return v;
  }
  readBool(): boolean { return this.read(1) === 1; }
}

export function encodeTcString(purposes: Partial<Record<number, boolean>>, opts: { cmpId?: number; now?: Date } = {}): string {
  const w = new BitWriter();
  const nowDeci = Math.floor((opts.now ?? new Date()).getTime() / 100);
  w.write(2, 6); // version
  w.write(nowDeci, 36); // created (deciseconds)
  w.write(nowDeci, 36); // lastUpdated
  w.write(opts.cmpId ?? DEMO_CMP_ID, 12);
  w.write(1, 12); // cmpVersion
  w.write(1, 6); // consentScreen (banner)
  w.write((( "E".charCodeAt(0) - 65) << 6) | ("N".charCodeAt(0) - 65), 12); // EN
  w.write(1, 12); // vendorListVersion
  w.write(4, 6); // tcfPolicyVersion
  w.writeBool(true); // isServiceSpecific
  w.writeBool(false); // useNonStandardStacks
  w.write(0, 12); // specialFeatureOptins: none
  for (let p = 1; p <= 24; p++) w.writeBool(Boolean(purposes[p]));
  for (let p = 1; p <= 24; p++) w.writeBool(false); // legitimate interests: none
  w.write(0, 12); // publisherRestrictionsLength
  return bytesToBase64Url(w.toBytes());
}

export function decodeTcString(input: string): DecodedTcString {
  const segment = input.trim().split(".")[0];
  if (!segment) throw new Error("Empty TC string");
  const r = new BitReader(base64UrlToBytes(segment));
  const version = r.read(6);
  if (version !== 2) throw new Error(`Unsupported TC string version: ${version} (expected 2)`);
  const created = new Date(r.read(36) * 100).toISOString();
  const lastUpdated = new Date(r.read(36) * 100).toISOString();
  const cmpId = r.read(12);
  const cmpVersion = r.read(12);
  const consentScreen = r.read(6);
  const langBits = r.read(12);
  const language = String.fromCharCode(65 + (langBits >> 6), 65 + (langBits & 63));
  const vendorListVersion = r.read(12);
  const tcfPolicyVersion = r.read(6);
  const isServiceSpecific = r.readBool();
  r.readBool(); // useNonStandardStacks
  const sfBits = r.read(12);
  const specialFeatureOptins = Array.from({ length: 12 }, (_, i) => i + 1).filter((id) => (sfBits >> (12 - id)) & 1);
  const purposeConsents: Record<number, boolean> = {};
  for (let p = 1; p <= 24; p++) purposeConsents[p] = r.readBool();
  return { version, created, lastUpdated, cmpId, cmpVersion, consentScreen, language, vendorListVersion, tcfPolicyVersion, isServiceSpecific, purposeConsents, specialFeatureOptins };
}
