import Parser from "rss-parser";
import { channelDirectory, resolveCatalog } from "../shared/curation.js";
import { parseProfile, CHANNEL } from "../shared/social.js";
import { profiles, sources } from "../sources.js";
import { readLimitedText } from "./limited.js";
import type { VideoItem } from "../types.js";


const FEED_TIMEOUT_MS = 12_000;
const CONCURRENCY = 4;

export interface VideoFetchHealth {
  kind: "creator" | "company";
  attempted: number;
  succeeded: number;
  failed: number;
  items: number;
  partial: boolean;
  lastAttemptAt: string;
  lastSuccessAt: string | null;
  errors: string[];
  errorByChannel: Record<string,string>;
}

const videoHealth: Record<"creator" | "company", VideoFetchHealth | null> = { creator: null, company: null };

export function getVideoFetchHealth(kind?: "creator" | "company"): VideoFetchHealth | VideoFetchHealth[] | null {
  if (kind) return videoHealth[kind];
  return [videoHealth.creator, videoHealth.company].filter((v): v is VideoFetchHealth => Boolean(v));
}

const parser = new Parser<{ "yt:channelId"?: string }>({
  customFields: {
    feed: ["yt:channelId"],
    item: [["media:group", "mediaGroup", { keepArray: false }]],
  },
});



export interface YtChannel {
  name: string;
  handle: string;
  channelId: string;
  channelUrl?: string;
  source?: "default" | "user";
}

export function getConfiguredYouTubeChannels(kind: "creator" | "company", includeMuted = false): YtChannel[] {
  return profiles().filter(p => (includeMuted || !p.muted) && p.kind === kind && p.feed === "youtube" && p.channelId)
    .map(p => ({
      channelId: p.channelId!, name: p.name, handle: p.handle, channelUrl: p.url,
      source: p.custom ? "user" : "default",
    }));
}

function extractVideoId(entry: Parser.Item): string | null {
  const raw = entry as Parser.Item & { id?: string };
  const id = raw.id ?? entry.guid ?? "";
  const match =
    String(id).match(/video:([A-Za-z0-9_-]+)/) ||
    String(entry.link ?? "").match(/[?&]v=([A-Za-z0-9_-]+)/) ||
    String(entry.link ?? "").match(/youtu\.be\/([A-Za-z0-9_-]+)/);
  return match?.[1] ?? null;
}

const FEED_ATTEMPTS = 2;
const FEED_RETRY_BASE_MS = 600;

// One retry for transient feed failures. Never retry a rate limit or a
// server-provided Retry-After within the same refresh.
async function fetchFeedXml(url: string): Promise<string> {
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= FEED_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
        headers: {
          "User-Agent": "AI-Pulse/2.1 (public feed reader)",
          Accept: "application/atom+xml, application/xml, text/xml, */*",
        },
      });
      if (res.ok) return await readLimitedText(res, 5 * 1024 * 1024);
      await res.body?.cancel();
      lastError = new Error(`HTTP ${res.status}`);
      // 4xx other than 404 won't change on retry.
      if (res.headers.has("retry-after") || (res.status < 500 && res.status !== 404)) break;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
    if (attempt < FEED_ATTEMPTS) await new Promise((r) => setTimeout(r, FEED_RETRY_BASE_MS * attempt));
  }
  throw lastError ?? new Error("feed fetch failed");
}

export function normalizeYouTubeChannelInput(input: string) {
  const profile = parseProfile(input, "youtube");
  if (profile.network !== "youtube" || profile.type !== "profile") throw new Error("Use a YouTube channel address.");
  return resolveCatalog(profile, channelDirectory(sources()));
}

export interface ResolvedYouTubeChannel extends YtChannel {
  kind: "creator" | "company";
  channelUrl: string;
  source: "user";
  initialVideos: VideoItem[];
}

function parseFeedVideos(parsed: { items: Parser.Item[] }, ch: YtChannel, kind: "creator" | "company"): VideoItem[] {
  const items: VideoItem[] = [];
  for (const entry of parsed.items.slice(0, 8)) {
    const videoId = extractVideoId(entry);
    if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) continue;
    const title = (entry.title ?? "Untitled").trim();
    const publishedAt = entry.isoDate ?? entry.pubDate;
    if (!publishedAt || !Number.isFinite(Date.parse(publishedAt))) continue;
    if (Date.parse(publishedAt) < Date.now() - 90 * 86400000 || Date.parse(publishedAt) > Date.now() + 300000) continue;
    items.push({
      id: videoId,
      title: title.slice(0, 400),
      link: `https://www.youtube.com/watch?v=${videoId}`,
      channel: ch.name,
      channelHandle: ch.handle || ch.channelId,
      channelId: ch.channelId,
      publishedAt: new Date(publishedAt).toISOString(),
      thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      fetchedAt: new Date().toISOString(),
      kind,
    });
  }
  return items;
}

export async function resolveYouTubeChannel(input: string, kind: "creator" | "company"): Promise<ResolvedYouTubeChannel> {
  const normalized = normalizeYouTubeChannelInput(input);
  const {channelId,handle,url:channelUrl} = normalized;
  if (!channelId) throw new Error("Paste the channel ID (UC…) or youtube.com/channel/UC… to read its feed. You can also save the profile link.");
  const feedXml = await fetchFeedXml(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`);
  const parsed = await parseChannel(feedXml, channelId);
  const title = parsed.title?.trim().slice(0,100) || normalized.name;
  const channel = { channelId, name: title, handle, channelUrl, kind, source: "user" as const };
  const initialVideos = parseFeedVideos(parsed, channel, kind);
  if (!initialVideos.length) throw new Error("No valid videos in the last 90 days");
  return { ...channel, initialVideos };
}

async function parseChannel(xml: string, channelId: string) {
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(xml)) throw new Error("Invalid YouTube feed");
  const parsed = await parser.parseString(xml);
  // The public Atom header sometimes omits the UC prefix.
  if (parsed["yt:channelId"] !== channelId && parsed["yt:channelId"] !== channelId.slice(2)) {
    throw new Error("YouTube channel ID mismatch");
  }
  return parsed;
}

export async function fetchChannelFeed(ch: YtChannel, kind: "creator" | "company" = "creator"): Promise<VideoItem[]> {
  if (!CHANNEL.test(ch.channelId)) throw new Error("Invalid YouTube channel ID");
  const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${ch.channelId}`;
  const xml = await fetchFeedXml(url);
  const parsed = await parseChannel(xml, ch.channelId);
  const videos = parseFeedVideos(parsed, ch, kind);
  if (!videos.length) throw new Error("No videos in the last 90 days");
  return videos;
}

async function fetchChannelFeeds(channels: YtChannel[], kind: "creator" | "company"): Promise<VideoItem[]> {
  const items: VideoItem[] = [];
  let ok = 0;
  let failed = 0;
  const errors: string[] = [];
  const errorByChannel: Record<string,string> = {};
  const attemptedAt = new Date().toISOString();

  for (let i = 0; i < channels.length; i += CONCURRENCY) {
    const batch = channels.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (ch) => {
        try {
          const videos = await fetchChannelFeed(ch);
          ok += 1;
          return videos;
        } catch (err) {
          failed += 1;
          const message = (err as Error).name === "TimeoutError"
            ? `timed out after ${FEED_TIMEOUT_MS}ms`
            : (err as Error).message;
          console.warn(`[YouTube] Failed ${ch.name}:`, message);
          errorByChannel["youtube:" + ch.channelId] = message;
          errors.push(`${ch.name}: ${message}`);
          return [] as VideoItem[];
        }
      }),
    );
    for (const batchItems of results) items.push(...batchItems);
  }

  console.log(`[YouTube] Completed (${kind}) with ${ok} ok, ${failed} failed (${items.length} videos)`);
  const previous = videoHealth[kind];
  videoHealth[kind] = {
    kind, attempted: channels.length, succeeded: ok, failed, items: items.length,
    partial: failed > 0 && ok > 0, lastAttemptAt: attemptedAt,
    // Empty results after total failure must not look like a successful update.
    lastSuccessAt: ok > 0 ? attemptedAt : previous?.lastSuccessAt ?? null,
    errors, errorByChannel,
  };

  const currentIds = new Set(getConfiguredYouTubeChannels(kind).map((channel) => channel.channelId));
  return items
    .filter((item) => {
      // A channel can be removed while a poll is in flight. Do not let that
      // late response resurrect its cached videos.
      const channel = channels.find((candidate) => item.channelHandle === candidate.handle || item.channelHandle === candidate.channelId);
      return channel ? currentIds.has(channel.channelId) : true;
    })
    .map((v) => ({ ...v, kind }))
    .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
}

export async function fetchCreatorVideos(): Promise<VideoItem[]> {
  return fetchChannelFeeds(getConfiguredYouTubeChannels("creator"), "creator");
}

export async function fetchCompanyVideos(): Promise<VideoItem[]> {
  return fetchChannelFeeds(getConfiguredYouTubeChannels("company"), "company");
}
