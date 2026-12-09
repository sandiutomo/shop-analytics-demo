import { apiDelete } from "@/lib/api";

/** Parse cookie names out of a `document.cookie` string (deduped, order-stable). */
export function parseCookieNames(cookieString: string): string[] {
  const names: string[] = [];
  for (const part of cookieString.split(";")) {
    const name = part.split("=")[0]?.trim();
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

/**
 * Expiry assignments that clear each cookie at path=/, both host-only and
 * with an explicit Domain attribute (first-party analytics cookies may be
 * set either way; a mismatch is the usual reason a "cleared" cookie survives).
 */
export function buildCookieExpiries(cookieString: string, hostname: string): string[] {
  const expired = "expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0";
  const out: string[] = [];
  for (const name of parseCookieNames(cookieString)) {
    out.push(`${name}=; ${expired}; path=/`);
    if (hostname) out.push(`${name}=; ${expired}; path=/; domain=${hostname}`);
  }
  return out;
}

/**
 * Full demo reset: delete the backend config (PUT can't save an empty stack —
 * platforms has min_length=1 — so reset goes through DELETE /config, which
 * returns Config to its never-configured defaults), wipe all local/session
 * storage (consent choice, ad-block sim, event log, cart, attribution, replay
 * rolls, coach state), expire every cookie on this origin — then reload at
 * Config. Throws if the delete fails, so the caller can tell the presenter
 * the stack itself was *not* reset instead of silently reloading stale.
 */
export async function resetDemo(): Promise<void> {
  await apiDelete("/config");
  for (const expiry of buildCookieExpiries(document.cookie, window.location.hostname)) {
    document.cookie = expiry;
  }
  try {
    localStorage.clear();
  } catch {
    /* storage unavailable (private mode) — reload still gives a clean boot */
  }
  try {
    sessionStorage.clear();
  } catch {
    /* see above */
  }
  window.location.assign("/");
}
