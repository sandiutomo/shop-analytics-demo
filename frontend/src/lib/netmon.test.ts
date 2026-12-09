import { describe, expect, it } from "vitest";
import { parseAutoHitNames } from "./netmon";

describe("parseAutoHitNames", () => {
  it("finds GA4 automatic events in collect URLs and bodies", () => {
    expect(parseAutoHitNames("https://www.google-analytics.com/g/collect?v=2&en=session_start&gcs=G100")).toEqual(["session_start"]);
    expect(parseAutoHitNames("en=first_visit&en=user_engagement")).toEqual(["first_visit", "user_engagement"]);
  });

  it("ignores demo-dispatched custom events", () => {
    expect(parseAutoHitNames("en=page_view&en=purchase&en=view_item_list")).toEqual([]);
  });

  it("dedupes repeats within one hit", () => {
    expect(parseAutoHitNames("en=session_start en=session_start")).toEqual(["session_start"]);
  });
});
