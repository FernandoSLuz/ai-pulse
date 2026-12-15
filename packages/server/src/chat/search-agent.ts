import type { ChatEnv, ChatMessage, SearchBackend, SearchResult } from "./types.js";
import { externalLink } from "../shared/urls.js";
import { readLimitedText } from "../fetchers/limited.js";

export function resolveSearchBackend(env: ChatEnv): SearchBackend {
  return env.tavilyKey ? "tavily" : "none";
}

/** One explicit opt-in per question. A phrase inside a message never triggers I/O. */
export async function searchThisTurn(enabled: unknown, messages: ChatMessage[], env: ChatEnv): Promise<SearchResult[] | null> {
  if (enabled !== true) return null;
  if (!env.tavilyKey) throw new Error("Web search is not configured.");
  const last = messages.at(-1);
  const query = last?.role === "user" && last.content.trim();
  if (!query || query.length > 400) throw new Error("Use a search query of 1–400 characters.");
  try {
    const res = await fetch("https://api.tavily.com/search", {
      method:"POST", redirect:"error", credentials:"omit",
      headers:{ "Content-Type":"application/json", Authorization:"Bearer " + env.tavilyKey },
      body: JSON.stringify({ query, search_depth:"basic", max_results:5, include_answer:false }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error("Search unavailable");
    }
    const payload = JSON.parse(await readLimitedText(res, 1024 * 1024));
    if (!Array.isArray(payload.results)) throw new Error("Missing results");
    const seen = new Set<string>();
    const results: SearchResult[] = [];
    for (const item of payload.results) {
      const url = externalLink(item?.url);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      results.push({
        title: (typeof item.title === "string" && item.title.slice(0,160)) || url,
        snippet: typeof item.content === "string" ? item.content.slice(0,400) : "",
        url,
      });
      if (results.length >= 5) break;
    }
    return results;
  } catch {
    // A provider may echo sensitive data. Never forward its error body.
    throw new Error("Tavily search failed. Check the connection and account settings.");
  }
}
