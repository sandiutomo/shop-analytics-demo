export function readPiwikVisitorId(cookieString: string, siteId: string): string | null {
  const cookies = cookieString.split(";").map((entry) => {
    const cookie = entry.trim();
    const separator = cookie.indexOf("=");
    return separator < 0
      ? null
      : { name: cookie.slice(0, separator), value: cookie.slice(separator + 1) };
  }).filter((cookie): cookie is { name: string; value: string } => cookie !== null && (cookie.name === "_pk_id" || cookie.name.startsWith("_pk_id.")));
  const cookie = cookies.find(({ name }) => name.split(".")[1] === siteId)
    ?? (cookies.length === 1 ? cookies[0] : null);
  return cookie?.value.split(".")[0] || null;
}

export function readHeapVisitorId(cookieString: string, appId: string): string | null {
  const cookies = cookieString.split(";").map((entry) => {
    const cookie = entry.trim();
    const separator = cookie.indexOf("=");
    return separator < 0
      ? null
      : { name: cookie.slice(0, separator), value: cookie.slice(separator + 1) };
  }).filter((cookie): cookie is { name: string; value: string } => cookie !== null
    && (cookie.name.startsWith("_hp5_meta.") || cookie.name.startsWith("_hp2_id.") || cookie.name === "_hp5_meta" || cookie.name === "_hp2_id"));
  const cookie = cookies.find(({ name }) => name.endsWith(`.${appId}`))
    ?? (cookies.length === 1 ? cookies[0] : null);
  if (!cookie) return null;

  let value = cookie.value;
  try {
    value = decodeURIComponent(value);
  } catch {
    // Some browsers expose the cookie value already decoded.
  }
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== "object" || parsed === null || !("userId" in parsed)) return null;
    const userId = parsed.userId;
    return typeof userId === "string" || typeof userId === "number" ? String(userId) || null : null;
  } catch {
    return null;
  }
}

export function readMoEngageDeviceId(cookieString: string): string | null {
  const cookies = cookieString.split(";").map((entry) => {
    const cookie = entry.trim();
    const separator = cookie.indexOf("=");
    return separator < 0
      ? null
      : { name: cookie.slice(0, separator), value: cookie.slice(separator + 1) };
  });
  return cookies.find((cookie) => cookie?.name === "moe_uuid")?.value
    ?? cookies.find((cookie) => cookie?.name === "moe_d_d")?.value
    ?? null;
}

export function readAdobeVisitorId(cookieString: string): { name: string; value: string } | null {
  const cookies = cookieString.split(";").map((entry) => {
    const cookie = entry.trim();
    const separator = cookie.indexOf("=");
    return separator < 0
      ? null
      : { name: cookie.slice(0, separator), value: cookie.slice(separator + 1) };
  });
  for (const name of ["s_ecid", "s_vi", "s_fid"]) {
    const cookie = cookies.find((candidate) => candidate?.name === name);
    if (cookie?.value) return { name, value: cookie.value };
  }
  return null;
}
