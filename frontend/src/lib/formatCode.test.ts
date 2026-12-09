import { describe, expect, it } from "vitest";
import { formatCode } from "./formatCode";

describe("formatCode", () => {
  it("expands a long consent-default object one property per line", () => {
    const out = formatCode(`gtag('consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', wait_for_update: 500 });`);
    expect(out).toContain("gtag('consent', 'default', {\n");
    expect(out).toContain("  analytics_storage: 'denied',\n");
    expect(out).toContain("  wait_for_update: 500,\n});");
  });

  it("keeps short objects inline and untouched string contents", () => {
    expect(formatCode(`fathom.trackEvent('example_event', { _value: 100 });`)).toBe(`fathom.trackEvent('example_event', { _value: 100 });`);
    expect(formatCode(`x('a{b},c;d');`)).toBe(`x('a{b},c;d');`);
  });

  it("expands function bodies, one statement per line", () => {
    const out = formatCode(`function gtag(){dataLayer.push(arguments);}`);
    expect(out).toBe("function gtag() {\n  dataLayer.push(arguments);\n}");
  });

  it("does not break for-loop headers at semicolons", () => {
    expect(formatCode(`for(var p=0;p<n.length;p++)heap[n[p]]=i(n[p]);`)).toContain("for (var p = 0; p < n.length; p++)");
  });

  it("indents script bodies and puts script tags on their own lines", () => {
    const out = formatCode(`<script>window.x = window.x || [];x.init({ api_host: 'https://example.com/some/reasonably/long/host/path', debug: true });</script>`);
    expect(out.split("\n")[0]).toBe("<script>");
    expect(out).toContain("\n  window.x = window.x || [];\n");
    expect(out.endsWith("</script>")).toBe(true);
  });

  it("GA4-shaped install snippet: no over-long lines outside comments, tags balanced", () => {
    const raw = `<script async src="https://www.googletagmanager.com/gtag/js?id=G-D2CGQ5FX1Y"></script>\n<script>\n  window.dataLayer = window.dataLayer || [];\n  function gtag(){dataLayer.push(arguments);}\n  gtag('consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', personalization_storage: 'denied', functionality_storage: 'granted', security_storage: 'granted', wait_for_update: 500 });\n  gtag('js', new Date());\n  gtag('config', 'G-D2CGQ5FX1Y', { debug_mode: true, send_page_view: false, user_id: 'u1' });\n  gtag('set', 'user_properties', {"user_id":"u1","loyalty_tier":"gold","lifetime_order_count":3});\n</script>`;
    const out = formatCode(raw);
    expect(out.match(/<script/g)?.length).toBe(raw.match(/<script/g)?.length);
    expect(out.match(/<\/script>/g)?.length).toBe(raw.match(/<\/script>/g)?.length);
    const long = out.split("\n").filter((l) => l.length > 92 && !l.trim().startsWith("//"));
    expect(long).toEqual([]);
    expect(out).toContain("'user_properties'");
    expect(out).toContain("user_properties");
  });
});
