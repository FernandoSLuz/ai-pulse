import { importLinks } from "./shared/transfer.js";
import type { Express } from "express";
import { getDb, getMeta, setMeta, deleteYouTubeUserChannel, getYouTubeUserChannels, upsertVideos } from "./db.js";
import { readLimitedText } from "./fetchers/limited.js";
import { resolveYouTubeChannel } from "./fetchers/youtube-channels.js";
import { getVideoFetchHealth } from "./fetchers/youtube-channels.js";
import { blueskyRequest, channelProfile, parseProfile, readBluesky, type Profile, type SocialPost } from "./shared/social.js";
import { channelDirectory, resolveCatalog, saveProfile, updatePreferences } from "./shared/curation.js";
import { configurationError, included, preferences, profiles, sources, writePreferences } from "./sources.js";
import type { VideoItem } from "./types.js";

interface Probe { profile: Profile; videos?: VideoItem[]; posts?: SocialPost[]; at: number }
const probes = new Map<string, Probe>();
const postsKey = "creator_posts_v1";
function savedPosts(): SocialPost[] { return JSON.parse(getMeta(postsKey) ?? "[]"); }

function savePosts(posts: SocialPost[]) {
  const ids = new Set(profiles().filter(p => p.feed === "bluesky").map(p => p.id));
  const entries = new Map([...savedPosts(), ...posts].filter(p => ids.has(p.authorId) &&
    Date.parse(p.publishedAt) > Date.now() - 90 * 86400000).map(p => [p.id, p]));
  setMeta(postsKey, JSON.stringify([...entries.values()].sort((a,b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, 500)));
}

async function bluesky(profile: Profile) {
  const response = await fetch(blueskyRequest(profile.handle), {
    redirect: "error", signal: AbortSignal.timeout(12000), headers: { Accept: "application/json" },
  });
  if (!response.ok) { await response.body?.cancel(); throw new Error("Bluesky HTTP " + response.status); }
  const results = readBluesky(profile, await readLimitedText(response, 2 * 1024 * 1024));
  if (!results.length) throw new Error("No original posts found within 90 days.");
  return results;
}

export async function refreshSocial() {
  const authors = profiles().filter(p => !p.muted && p.feed === "bluesky");
  const errors: Record<string, string> = {};
  for (let i = 0; i < authors.length; i += 3) {
    await Promise.all(authors.slice(i, i + 3).map(async author => {
      try {
        const items = await bluesky(author);
        if (profiles().some(p => p.id === author.id && !p.muted)) savePosts(items);
      } catch (error) { errors[author.id] = (error as Error).message; }
    }));
  }
  setMeta("social_errors", JSON.stringify(errors));
}

async function test(profile: Profile, useCached: boolean): Promise<Probe> {
  const key = profile.kind + "|" + profile.url;
  const prior = probes.get(key);
  if (useCached && prior && Date.now() - prior.at < 120000) return prior;
  const probe: Probe = { profile, at: Date.now() };
  if (profile.type === "profile" && profile.network === "youtube" && profile.channelId) {
    const resolved = await resolveYouTubeChannel(profile.url, profile.kind);
    if (!resolved.initialVideos.length) throw new Error("The channel has no valid recent videos.");
    probe.profile = channelProfile({ ...resolved, handle:profile.handle }, profile.kind);
    probe.videos = resolved.initialVideos;
  } else if (profile.type === "profile" && profile.network === "bluesky") {
    probe.posts = await bluesky(profile);
    probe.profile = { ...profile, feed: "bluesky" };
  }
  if (probes.size >= 100) probes.delete(probes.keys().next().value!);
  probes.set(key, probe);
  return probe;
}

export function libraryPayload() {
  const entries = profiles();
  const enabled = new Set(entries.filter(p => !p.muted).map(p => p.id));
  const { mutedFeeds, labs, automatic, removed } = preferences();
  return {
    entries, channels:channelDirectory(sources()), mutedFeeds, labs, automatic, removedCount: removed.length,
    feeds: sources().feeds, error: configurationError(), videoHealth: getVideoFetchHealth(),
    health: JSON.parse(getMeta("feed_health") ?? "[]"),
    posts: savedPosts().filter(p => enabled.has(p.authorId) && Date.parse(p.publishedAt) >= Date.now() - 90 * 86400000),
    errors: JSON.parse(getMeta("social_errors") ?? "{}"),
  };
}

export function registerLibrary(app: Express) {
  app.get("/api/library", (_req, res) => res.json(libraryPayload()));
  app.post("/api/library", async (req, res) => {
    try {
      const { action, id, input, network, kind, label } = req.body ?? {};
      if (action === "importLinks") {
        writePreferences(importLinks(input,channelDirectory(sources()),included(),preferences()));
      } else if (["test", "add", "link"].includes(action)) {
        if (typeof input !== "string" || typeof network !== "string") throw new Error("Missing address or network.");
        const parsed = resolveCatalog(parseProfile(input, network, kind), channelDirectory(sources()));
        const probe = action === "link" ? { profile: parsed } as Probe : await test(parsed, action === "add");
        const profile = probe.profile;
        if (action === "test") {
          res.json({ profile, recent: probe.videos?.length ?? probe.posts?.length ?? 0 });
          return;
        }
        const name = typeof label === "string" ? label.trim().slice(0,80) : "";
        getDb().transaction(() => {
          writePreferences(saveProfile(preferences(), included(), { ...profile, name: name || profile.name }));
          if (probe.videos) upsertVideos(probe.videos);
          if (probe.posts) savePosts(probe.posts);
        })();
      } else {
        getDb().transaction(() => {
          const next = updatePreferences(preferences(), action, id, sources(), included());
          if (action === "remove") {
            const legacy = getYouTubeUserChannels().find(c => "youtube:" + c.channelId === id);
            if (legacy) {
              deleteYouTubeUserChannel(legacy.channelId, legacy.kind);
              next.removed = next.removed.filter(key => key !== id);
            }
          }
          writePreferences(next);
          if (action === "remove") savePosts([]);
        })();
      }
      res.json(libraryPayload());
    } catch (error) {
      res.status(400).json({ error: (error as Error).message.slice(0,220) });
    }
  });
}
