import { describe, expect, it } from "vitest";
import { buildOpenAIUser, buildSnapUser, buildSpotifyAdvancedMatch, normalizeMatchEmail, normalizeMatchName, normalizeMatchPhone } from "@/lib/advancedMatching";

describe("normalization (OpenAI Measurement Pixel doc rules)", () => {
  it("email: trim + lowercase", () => {
    expect(normalizeMatchEmail("  Budi@Example.COM ")).toBe("budi@example.com");
    expect(normalizeMatchEmail("")).toBeUndefined();
    expect(normalizeMatchEmail(undefined)).toBeUndefined();
  });

  it("phone: digits with country code, no +, separators or leading zeroes", () => {
    expect(normalizeMatchPhone("+1 (415) 555-2671")).toBe("14155552671");
    expect(normalizeMatchPhone("+6281234567890")).toBe("6281234567890");
    expect(normalizeMatchPhone("62812 3456 7890")).toBe("6281234567890");
    expect(normalizeMatchPhone("123")).toBeUndefined(); // too short
    expect(normalizeMatchPhone("+")).toBeUndefined();
  });

  it("names: lowercase, strip whitespace + ASCII punctuation, keep non-ASCII", () => {
    expect(normalizeMatchName("Mary Jane")).toBe("maryjane");
    expect(normalizeMatchName("O'Connor")).toBe("oconnor");
    expect(normalizeMatchName("José")).toBe("josé");
    expect(normalizeMatchName("  ")).toBeUndefined();
  });
});

describe("buildOpenAIUser", () => {
  it("hashes identifiers and passes geo through plain", () => {
    const user = buildOpenAIUser({
      email: "Budi@Example.com",
      phone: "+6281234567890",
      user_id: "cust_demo_1042",
      first_name: "Budi",
      last_name: "Santoso",
      city: "Jakarta Selatan",
      postal_code: "12190",
      country: "id",
      loyalty_tier: "gold", // not a match key: ignored
    });
    expect(user).toEqual({
      email_sha256: "0b56f1259b38a335ddd59dde3b9e33ce84db52ca53b050c4d28e1fd0bb2b1525",
      phone_number_sha256: "dd752605096029a73495a91862983963e1947a834a4300808074185af10bb725",
      external_id_sha256: "516e1b22430b49eb43a5c87b80568607d7eeed598bae4d036c97f4a96302e683",
      first_name_sha256: "24263bfaefb124c488c2f5e63d1d30b418f51d0d6f5b380aa1956ec40ea57278",
      last_name_sha256: "884ace7632428d815f546c2b854dbfdc0d89f5a0d348444d6237e2dc404892f8",
      country: "ID",
      city: "Jakarta Selatan",
      postal_code: "12190",
    });
  });

  it("accepts canonical short keys (em/ph/fn/ln/ct/st/zp) like the long forms", () => {
    expect(buildOpenAIUser({
      em: "Budi@Example.com",
      ph: "+6281234567890",
      external_id: "cust_demo_1042",
      fn: "Budi",
      ln: "Santoso",
      ct: "Jakarta Selatan",
      st: "JK",
      zp: "12190",
      country: "id",
    })).toEqual({
      email_sha256: "0b56f1259b38a335ddd59dde3b9e33ce84db52ca53b050c4d28e1fd0bb2b1525",
      phone_number_sha256: "dd752605096029a73495a91862983963e1947a834a4300808074185af10bb725",
      external_id_sha256: "516e1b22430b49eb43a5c87b80568607d7eeed598bae4d036c97f4a96302e683",
      first_name_sha256: "24263bfaefb124c488c2f5e63d1d30b418f51d0d6f5b380aa1956ec40ea57278",
      last_name_sha256: "884ace7632428d815f546c2b854dbfdc0d89f5a0d348444d6237e2dc404892f8",
      country: "ID",
      city: "Jakarta Selatan",
      region: "JK",
      postal_code: "12190",
    });
  });

  it("accepts external_id / phone_number aliases and state→region, omits blanks", () => {
    expect(buildOpenAIUser({ external_id: "x1", phone_number: "+14155552671", state: "CA" })).toMatchObject({
      phone_number_sha256: "758fbf68945f21c416814c539ab578876c8d98fb69e6da692def92cd52417fe0",
      region: "CA",
    });
    expect(buildOpenAIUser({ email: " ", phone: "12" })).toEqual({});
    expect(buildOpenAIUser({})).toEqual({});
  });
});

describe("buildSpotifyAdvancedMatch", () => {
  const match = { email: "budi@example.com", phone: "+6281234567890", external_id: "cust_demo_1042" };

  it("attaches no identifiers before checkout (match rows alone are not enough)", () => {
    expect(buildSpotifyAdvancedMatch(match)).toEqual({});
  });

  it("from checkout on, uses scraped contact data plus the known external ID", () => {
    expect(buildSpotifyAdvancedMatch(match, { email: "New@Example.com", phone_number: "+62 812-3456-7890" })).toEqual({
      external_id: "516e1b22430b49eb43a5c87b80568607d7eeed598bae4d036c97f4a96302e683",
      hashed_email: "f0030501023327437b06e5c6f87df7871b8e704ae608d1d0b7b24fdd2a06c716",
      hashed_phone_number: "dd752605096029a73495a91862983963e1947a834a4300808074185af10bb725",
    });
  });
});

describe("buildSnapUser", () => {
  it("hashes email + phone only", () => {
    expect(buildSnapUser({ email: "budi@example.com", phone: "+6281234567890", first_name: "Budi" })).toEqual({
      user_email: "0b56f1259b38a335ddd59dde3b9e33ce84db52ca53b050c4d28e1fd0bb2b1525",
      user_phone_number: "dd752605096029a73495a91862983963e1947a834a4300808074185af10bb725",
    });
    expect(buildSnapUser({ city: "Jakarta" })).toEqual({});
    // canonical short keys hash identically
    expect(buildSnapUser({ em: "budi@example.com", ph: "+6281234567890" })).toEqual({
      user_email: "0b56f1259b38a335ddd59dde3b9e33ce84db52ca53b050c4d28e1fd0bb2b1525",
      user_phone_number: "dd752605096029a73495a91862983963e1947a834a4300808074185af10bb725",
    });
  });
});
