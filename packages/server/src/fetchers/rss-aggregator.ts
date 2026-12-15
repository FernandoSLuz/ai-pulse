import Parser from "rss-parser";
import { sources, preferences } from "../sources.js";
import { dedupeByCredibility, storyFrom } from "../shared/news.js";
import { storyKey } from "../shared/urls.js";
import { readLimitedText } from "./limited.js";
export { normalizeUrl } from "../shared/urls.js";
export { dedupeByCredibility, hasAiSubject, scoreRelevance } from "../shared/news.js";
import type { NewsItem } from "../types.js";
import { createHash } from "node:crypto";

const FEED_TIMEOUT_MS = 15_000;
const parser = new Parser();
export interface FeedHealth {
  source: string;
  checkedAt: string;
  latest: string | null;
  count: number;
  error: string | null;
}


export interface NewsFetchResult {
  items: NewsItem[];
  feedsOk: number;
  feedsFailed: number;
  health: FeedHealth[];
}

function isRetryableFeedError(message: string): boolean {
  return /timed out|TimeoutError|abort|EAI_AGAIN|ENOTFOUND|ECONNRESET|ETIMEDOUT|socket hang up|503|502/i.test(
    message,
  );
}

function formatFetchError(err: unknown): string {
  const e = err as Error;
  if (e.name === "TimeoutError" || e.name === "AbortError") {
    return `timed out after ${FEED_TIMEOUT_MS}ms`;
  }
  return e.message ?? String(err);
}

async function fetchFeedXml(url: string): Promise<string> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(FEED_TIMEOUT_MS), redirect: "error",
    headers: {
      "User-Agent": "AI-Pulse/2.1 (public feed reader)",
      Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*",
    },
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error("HTTP " + res.status + (res.headers.has("retry-after") ? " · retry later" : ""));
  }
  const text = await readLimitedText(res, 8 * 1024 * 1024);
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text)) throw new Error("Unsupported feed declarations");
  return text;
}

async function parseFeedWithRetry(url: string) {
  try {
    const xml = await fetchFeedXml(url);
    return parser.parseString(xml);
  } catch (err) {
    if (!isRetryableFeedError(formatFetchError(err)) || formatFetchError(err).includes("retry later")) throw err;
    await new Promise((r) => setTimeout(r, 750));
    const xml = await fetchFeedXml(url);
    return parser.parseString(xml);
  }
}

export function hashId(link: string, title = ""): string {
  return createHash("sha256").update(`${storyKey(link)}|${title}`).digest("hex");
}

export async function fetchAllNews(): Promise<NewsFetchResult> {
  const muted = preferences().mutedFeeds;
  const feeds = sources().feeds.filter(feed => !muted.includes(feed.source));
  const health: FeedHealth[] = [];
  const items: NewsItem[] = [];
  let feedsOk = 0;
  let feedsFailed = 0;

  // Stagger bursts slightly to reduce DNS/timeout storms under flaky networks.
  const concurrency = 5;
  for (let i = 0; i < feeds.length; i += concurrency) {
    const batch = feeds.slice(i, i + concurrency);
    await Promise.all(
      batch.map(async (feed) => {
        try {
          const parsed = await parseFeedWithRetry(feed.url);
          const results = parsed.items.slice(0, 45).flatMap(entry => {
            const story = storyFrom({
              title: entry.title ?? "", summary: entry.contentSnippet ?? entry.content ?? entry.summary ?? "",
              link: entry.link ?? entry.guid ?? "", date: entry.isoDate ?? entry.pubDate ?? "",
            }, feed.source, feed.tier);
            return story ? [{ ...story, id: hashId(story.link) }] : [];
          }).sort((a,b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, 20);
          if (!parsed.items.some(entry => {
            const date = Date.parse(entry.isoDate ?? entry.pubDate ?? "");
            return date > Date.now() - 90 * 86400000 && date <= Date.now() + 300000;
          })) throw new Error("No dated entries within 90 days");
          feedsOk++;
          items.push(...results);
          health.push({ source: feed.source, checkedAt: new Date().toISOString(),
            latest: results[0]?.publishedAt ?? null, count: results.length, error: null });
        } catch (err) {
          feedsFailed++;
          health.push({ source: feed.source, checkedAt: new Date().toISOString(),
            latest: null, count: 0, error: formatFetchError(err).slice(0, 160) });
          console.warn(`[RSS] Failed ${feed.source}:`, formatFetchError(err));
        }
      }),
    );
  }

  if (feedsFailed > 0) {
    console.log(`[RSS] Completed with ${feedsOk} ok, ${feedsFailed} failed`);
  }

  return {
    items: dedupeByCredibility(items),
    feedsOk,
    feedsFailed, health,
  };
}
