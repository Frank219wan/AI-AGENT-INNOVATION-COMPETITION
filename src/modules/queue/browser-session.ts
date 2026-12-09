import { newBrowserCredential, browserCredentialDigest } from "./token";

export const BROWSER_COOKIE_NAME =
  process.env.NODE_ENV === "production" ? "__Host-pf_browser" : "pf_browser";
export const BROWSER_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

export function getOrCreateBrowserCredential(value: string | undefined): {
  credential: string;
  created: boolean;
} {
  if (value && browserCredentialDigest(value)) {
    return { credential: value, created: false };
  }
  return { credential: newBrowserCredential(), created: true };
}

export function sameOriginWrite(request: Request): boolean {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  if (!origin || (fetchSite && fetchSite !== "same-origin")) return false;
  try {
    const requestUrl = new URL(request.url);
    // Next.js can normalize the internal URL to localhost while preserving
    // the actual browser Host header (for example 127.0.0.1 in development).
    const host = request.headers.get("host") ?? requestUrl.host;
    const protocol =
      process.env.NODE_ENV === "production" ? "https:" : requestUrl.protocol;
    return new URL(origin).origin === new URL(`${protocol}//${host}`).origin;
  } catch {
    return false;
  }
}
