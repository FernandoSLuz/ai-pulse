/** Input may be third-party HTML, cached data or a pasted link. No ambient credentials. */
export function webUrl(input: unknown): URL | null {
  if (typeof input !== "string" || input.length > 4096 ||
      !/^https:\/\//i.test(input) || /[\s\\\u0000-\u001f\u007f]/.test(input)) return null;
  try {
    const url = new URL(input);
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !url.hostname.includes(".") || url.hostname.endsWith(".") ||
        /(?:\.local(?:host)?|\.internal|\.home|\.lan|\.\d+)$/i.test(url.hostname)) return null;
    return url;
  } catch { return null; }
}

export function externalLink(input: unknown): string {
  return webUrl(input)?.href ?? "";
}

export function normalizeUrl(input: string): string {
  const url = webUrl(input);
  if (!url) return "";
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_.*|gclid|fbclid|mc_cid|mc_eid|ref)$/i.test(key)) url.searchParams.delete(key);
  }
  return url.href;
}

// Deduplication must never change a publisher's actual host or significant trailing slash.
export function storyKey(link: string): string {
  const canonical = normalizeUrl(link);
  if (!canonical) return "";
  const url = new URL(canonical);
  url.hostname = url.hostname.replace(/^www\./, "");
  url.searchParams.sort();
  return url.origin + (url.pathname.replace(/\/+$/, "") || "/") + url.search;
}
