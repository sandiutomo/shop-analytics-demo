import { describe, expect, it } from "vitest";
import { readAbTastyVisitorIdCookie, readAdobeVisitorId, readCleverTapGuid, readContentsquareVisitorId, readContentsquareVisitorIdCookie, readFullstoryIdCookie, readGclAuBrowserIdCookie, readGclAwClickIdCookie, readHeapVisitorId, readHeapVisitorIdCookie, readKlaviyoIdCookie, readMoEngageDeviceId, readMoEngageDeviceIdCookie, readMoEngageDeviceIdFromStorage, readPianoVisitorId, readPianoVisitorIdCookie, readPiwikVisitorId, readPiwikVisitorIdCookie, readSnowplowVisitorIdCookie, readTealiumVisitorIdCookie } from "./analyticsIdentity";

describe("readPiwikVisitorId", () => {
  it("extracts the visitor ID from the matching Piwik cookie", () => {
    expect(readPiwikVisitorId("_pk_id.site-a.hash=visitor-a.123.456; _pk_id.site-b.hash=visitor-b.789.012", "site-b"))
      .toBe("visitor-b");
  });

  it("uses the only Piwik ID cookie when its site suffix differs", () => {
    expect(readPiwikVisitorId("_pk_id.other-site.hash=visitor-id.123.456", "configured-site"))
      .toBe("visitor-id");
  });

  it("supports the unsuffixed Piwik cookie name", () => {
    expect(readPiwikVisitorId("_pk_id=visitor-id.123.456", "configured-site"))
      .toBe("visitor-id");
  });

  it("does not attribute a visitor ID from another site when multiple Piwik cookies exist", () => {
    expect(readPiwikVisitorId("_pk_id.site-a.hash=visitor-a.123; _pk_id.site-b.hash=visitor-b.456", "site-c"))
      .toBeNull();
  });
});

describe("readHeapVisitorId", () => {
  it("extracts the Heap visitor userId from the matching v5 metadata cookie", () => {
    expect(readHeapVisitorId(
      "_hp5_meta.app-a=%7B%22userId%22%3A%221234%22%2C%22identity%22%3A%22customer-1%22%7D; _hp5_meta.app-b=%7B%22userId%22%3A%225678%22%7D",
      "app-b",
    )).toBe("5678");
  });

  it("supports the legacy Heap cookie and an unsuffixed single cookie", () => {
    expect(readHeapVisitorId("_hp2_id.app-a=%7B%22userId%22%3A9876%7D", "app-a")).toBe("9876");
    expect(readHeapVisitorId("_hp5_meta=%7B%22userId%22%3A%221234%22%7D", "unknown-app")).toBe("1234");
  });

  it("does not use a different Heap app cookie when multiple apps are present", () => {
    expect(readHeapVisitorId(
      "_hp5_meta.app-a=%7B%22userId%22%3A%221234%22%7D; _hp2_id.app-b=%7B%22userId%22%3A%225678%22%7D",
      "app-c",
    )).toBeNull();
  });
});

describe("readMoEngageDeviceId", () => {
  it("prefers the device ID cookie and falls back to the cross-subdomain device ID", () => {
    expect(readMoEngageDeviceId("moe_uuid=device-a; moe_d_d=device-b")).toBe("device-a");
    expect(readMoEngageDeviceId("moe_d_d=device-b")).toBe("device-b");
    expect(readMoEngageDeviceId("other=value")).toBeNull();
  });

  it("extracts the device ID from compressed moe_u_d / moe_d_d cookie objects", () => {
    const userCookie = encodeURIComponent(JSON.stringify({ d_uid: "uid-from-u", a: [] }));
    expect(readMoEngageDeviceIdCookie(`moe_u_d=${userCookie}`)).toEqual({ name: "moe_u_d", value: "uid-from-u" });
    const deviceCookie = encodeURIComponent(JSON.stringify({ deviceUniqueId: "uid-from-d" }));
    expect(readMoEngageDeviceIdCookie(`moe_d_d=${deviceCookie}`)).toEqual({ name: "moe_d_d", value: "uid-from-d" });
    // A JSON blob in moe_d_d must never surface as the raw cookie string.
    expect(readMoEngageDeviceId(`moe_d_d=${deviceCookie}`)).toBe("uid-from-d");
  });

  it("reads deviceUuid from MOE_DATA localStorage (USER_DATA, incl. prefixed keys)", () => {
    expect(readMoEngageDeviceIdFromStorage(JSON.stringify({ USER_DATA: { deviceUuid: "dev-1" } })))
      .toEqual({ name: "MOE_DATA", value: "dev-1" });
    expect(readMoEngageDeviceIdFromStorage(JSON.stringify({ app1_USER_DATA: { d_id: "dev-2" } })))
      .toEqual({ name: "MOE_DATA", value: "dev-2" });
    expect(readMoEngageDeviceIdFromStorage(JSON.stringify({ DEVICE_DATA: { deviceUniqueId: "dev-3" } })))
      .toEqual({ name: "MOE_DATA", value: "dev-3" });
    expect(readMoEngageDeviceIdFromStorage(JSON.stringify({ TELEMETRY: {} }))).toBeNull();
    expect(readMoEngageDeviceIdFromStorage(null)).toBeNull();
  });
});

describe("readCleverTapGuid", () => {
  const guid = "123e4567-e89b-12d3-a456-426614174000";

  it("parses the URL-encoded JSON GUID from WZRK_G localStorage", () => {
    expect(readCleverTapGuid(encodeURIComponent(JSON.stringify(guid)))).toEqual({ name: "WZRK_G", value: guid });
    expect(readCleverTapGuid(guid)).toEqual({ name: "WZRK_G", value: guid });
  });

  it("falls back to the WZRK_G cookie and ignores unrelated values", () => {
    expect(readCleverTapGuid(null, `WZRK_G=${encodeURIComponent(JSON.stringify(guid))}; other=1`))
      .toEqual({ name: "WZRK_G", value: guid });
    expect(readCleverTapGuid("not-a-guid")).toBeNull();
  });
});

describe("readPianoVisitorId", () => {
  it("extracts browserId from the URL-encoded _pcid JSON cookie", () => {
    expect(readPianoVisitorId(
      "_pcid=%7B%22browserId%22%3A%22mg0j6i6ct4vxgjb9%22%2C%22_t%22%3A%22mwj35h8y%7Cmgum2u4y%22%7D; _pctx=context",
    )).toBe("mg0j6i6ct4vxgjb9");
  });

  it("supports the legacy pa_vid cookie and ignores unrelated cookies", () => {
    expect(readPianoVisitorId("pa_vid=legacy-visitor; _pctx=context")).toBe("legacy-visitor");
    expect(readPianoVisitorId("_pctx=context; _pprv=consent")).toBeNull();
  });

  it("ignores a malformed _pcid value instead of returning its raw JSON", () => {
    expect(readPianoVisitorId("_pcid=not-json")).toBeNull();
  });
});

describe("readAdobeVisitorId", () => {
  it("extracts the numeric MCMID ECID from pipe-delimited s_ecid / AMCV values", () => {
    expect(readAdobeVisitorId("s_ecid=MCMID%7C12345%7CMCAAMLH-1%7CMCORG%7Cxyz"))
      .toEqual({ name: "s_ecid", value: "12345" });
    expect(readAdobeVisitorId("AMCV_ABC@AdobeOrg=MCMID%7C999888%7CMCAID%7Cabc", "ABC@AdobeOrg"))
      .toEqual({ name: "AMCV_ABC@AdobeOrg", value: "999888" });
  });

  it("prefers the persistent ECID cookie then falls back to Analytics visitor cookies", () => {
    expect(readAdobeVisitorId("s_ecid=ecid-1; s_vi=visitor-1")).toEqual({ name: "s_ecid", value: "ecid-1" });
    expect(readAdobeVisitorId("s_vi=visitor-1; s_fid=fallback-1")).toEqual({ name: "s_vi", value: "visitor-1" });
    expect(readAdobeVisitorId("s_fid=fallback-1")).toEqual({ name: "s_fid", value: "fallback-1" });
    expect(readAdobeVisitorId("s_cc=true")).toBeNull();
  });
});

describe("identity detail parsers report the source cookie", () => {
  it("names the exact _pk_id cookie for Matomo/Piwik PRO", () => {
    expect(readPiwikVisitorIdCookie("_pk_id.site-b.hash=visitor-b.789.012", "site-b"))
      .toEqual({ name: "_pk_id.site-b.hash", value: "visitor-b" });
  });

  it("names the Heap cookie the userId came from", () => {
    expect(readHeapVisitorIdCookie("_hp5_meta.app-a=%7B%22userId%22%3A%221234%22%7D", "app-a"))
      .toEqual({ name: "_hp5_meta.app-a", value: "1234" });
    expect(readHeapVisitorIdCookie("_hp2_id.app-a=%7B%22userId%22%3A9876%7D", "app-a"))
      .toEqual({ name: "_hp2_id.app-a", value: "9876" });
  });

  it("names the MoEngage device cookie that won", () => {
    expect(readMoEngageDeviceIdCookie("moe_d_d=device-b")).toEqual({ name: "moe_d_d", value: "device-b" });
    expect(readMoEngageDeviceIdCookie("moe_uuid=device-a; moe_d_d=device-b")).toEqual({ name: "moe_uuid", value: "device-a" });
  });

  it("names _pcid vs the legacy pa_vid cookie for Piano", () => {
    expect(readPianoVisitorIdCookie("_pcid=%7B%22browserId%22%3A%22browser-1%22%7D"))
      .toEqual({ name: "_pcid", value: "browser-1" });
    expect(readPianoVisitorIdCookie("pa_vid=legacy-visitor"))
      .toEqual({ name: "pa_vid", value: "legacy-visitor" });
  });

  it("names the Snowplow _sp_id.<domain-hash> cookie and reads its domain_userid", () => {
    expect(readSnowplowVisitorIdCookie("_sp_id.abc123=%7B%22id%22%3A%22domain-user-1%22%7D; _sp_ses.abc123=%7B%22id%22%3A%22session-1%22%7D"))
      .toEqual({ name: "_sp_id.abc123", value: "domain-user-1" });
    expect(readSnowplowVisitorIdCookie("_sp_ses.abc123=%7B%7D")).toBeNull();
  });

  it("reads Tealium v_id from utag_main and split-cookie variants", () => {
    expect(readTealiumVisitorIdCookie("utag_main=v_id%3A1730000000000*1$ses_id%3A9"))
      .toEqual({ name: "utag_main", value: "1730000000000*1" });
    expect(readTealiumVisitorIdCookie("utag_main_v_id=visitor-9"))
      .toEqual({ name: "utag_main_v_id", value: "visitor-9" });
    expect(readTealiumVisitorIdCookie("_ga=GA1.2.1.2")).toBeNull();
  });

  it("reads the AB Tasty uid field and Klaviyo __kla_id identity", () => {
    expect(readAbTastyVisitorIdCookie("ABTasty=uid%3Dvisitor-1%26fst%3D1"))
      .toEqual({ name: "ABTasty", value: "visitor-1" });
    expect(readKlaviyoIdCookie("__kla_id=%7B%22%24exchange_id%22%3A%22kx-1%22%7D"))
      .toEqual({ name: "__kla_id", value: "kx-1" });
    expect(readKlaviyoIdCookie("__kla_id=raw-id-1")).toEqual({ name: "__kla_id", value: "raw-id-1" });
  });

  it("decodes the Base64 JSON identity Klaviyo actually writes to __kla_id", () => {
    const identity = Buffer.from(JSON.stringify({ $exchange_id: "kx-1", cid: "client-1" }), "utf8").toString("base64");
    expect(readKlaviyoIdCookie(`__kla_id=${encodeURIComponent(identity)}`))
      .toEqual({ name: "__kla_id", value: "kx-1" });
    const anonOnly = Buffer.from(JSON.stringify({ $anonymous: "anon-1", cid: "client-1" }), "utf8").toString("base64");
    expect(readKlaviyoIdCookie(`__kla_id=${anonOnly}`)).toEqual({ name: "__kla_id", value: "anon-1" });
    const cidOnly = Buffer.from(JSON.stringify({ cid: "client-9" }), "utf8").toString("base64");
    expect(readKlaviyoIdCookie(`__kla_id=${cidOnly}`)).toEqual({ name: "__kla_id", value: "client-9" });
    // A Base64 identity object without any ID field must not surface as the "ID".
    const emailOnly = Buffer.from(JSON.stringify({ $email: "a@b.c" }), "utf8").toString("base64");
    expect(readKlaviyoIdCookie(`__kla_id=${emailOnly}`)).toBeNull();
  });

  it("reads the Google Ads _gcl_au browser ID and _gcl_aw click ID segments", () => {
    expect(readGclAuBrowserIdCookie("_gcl_au=1.1.929133366.1796819210; other=1"))
      .toEqual({ name: "_gcl_au", value: "929133366.1796819210" });
    expect(readGclAuBrowserIdCookie("_ga=GA1.2.111.222")).toBeNull();
    expect(readGclAwClickIdCookie("_gcl_aw=GCL.1796819210.Cj0Kabc-123_XYZ"))
      .toEqual({ name: "_gcl_aw", value: "Cj0Kabc-123_XYZ" });
    expect(readGclAwClickIdCookie("_gcl_aw=GCL.1796819210.")).toBeNull();
  });

  it("reads the Fullstory fs_uid cookie for the configured org", () => {
    expect(readFullstoryIdCookie("fs_uid_o-ABC=uid-1; fs_uid_o-DEF=uid-2", "o-DEF"))
      .toEqual({ name: "fs_uid_o-DEF", value: "uid-2" });
    expect(readFullstoryIdCookie("fs_uid_o-ABC=uid-1", "o-OTHER"))
      .toEqual({ name: "fs_uid_o-ABC", value: "uid-1" });
  });

  it("reads the Contentsquare visitor UUID (first _cs_id segment)", () => {
    const value = "5c8f99e9-46cc-a2cc-b049-031bfdb3d43b.1661526503.5.1661785703.1661785703.1.1695690503380.1.d5ae589256d3";
    expect(readContentsquareVisitorIdCookie(`_cs_id=${value}; _cs_s=5.0.U.3.1`))
      .toEqual({ name: "_cs_id", value: "5c8f99e9-46cc-a2cc-b049-031bfdb3d43b" });
    expect(readContentsquareVisitorIdCookie("_cs_s=5.0.U.3.1")).toBeNull();
    expect(readContentsquareVisitorId(value)).toEqual({ name: "_cs_id", value: "5c8f99e9-46cc-a2cc-b049-031bfdb3d43b" });
  });
});
