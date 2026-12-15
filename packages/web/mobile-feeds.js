import { storyFrom } from "./shared/news.js";
import { channelProfile, readBluesky, blueskyRequest } from "./shared/social.js";
import { SWE_URL, emptyBoard, definitions, parseSwe } from "./shared/boards.js";

function xml(text) {
  if (text.length > 8 * 1024 * 1024 || /<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text)) {
    throw new Error("Unsupported XML declarations or size");
  }
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length ||
      !["rss","feed","RDF"].includes(doc.documentElement.localName)) throw new Error("Invalid public feed");
  return doc;
}
const children = (node, key) => [...node.children].filter(c => c.localName === key);
const value = (node, key) => children(node, key)[0]?.textContent?.trim() || "";
const recent = (ms, now) => ms <= now + 300000 && ms >= now - 90 * 86400000;
const newest = (a,b) => b.publishedAt.localeCompare(a.publishedAt);

export function newsFeed(feed, body, now = Date.now()) {
  const root = xml(body).documentElement;
  const atom = root.localName === "feed";
  const items = children(children(root,"channel")[0] || root, atom ? "entry" : "item");
  let dated = false;
  const stories = [];
  for (const item of items.slice(0,45)) {
    const date = value(item,"published") || value(item,"pubDate") || value(item,"date") || value(item,"updated");
    if (recent(Date.parse(date), now)) dated = true;
    const alternate = children(item,"link").find(l => !l.hasAttribute("rel") || l.getAttribute("rel") === "alternate");
    const story = storyFrom({
      title:value(item,"title"), link:alternate?.getAttribute("href") || alternate?.textContent?.trim() || value(item,"guid"),
      summary:value(item,"description") || value(item,"summary") || value(item,"content") || value(item,"encoded"), date,
    }, feed.source, feed.tier, now);
    if (story) stories.push(story);
  }
  if (!dated) throw new Error("No dated entries within 90 days");
  return stories.sort(newest).slice(0,20);
}

export function youtubeFeed(profile, body, now = Date.now()) {
  const root = xml(body).documentElement;
  const channel = value(root,"channelId");
  // YouTube currently omits the UC prefix in the Atom feed header.
  if (![profile.channelId,profile.channelId.slice(2)].includes(channel)) throw new Error("Channel ID mismatch");
  const videos = [];
  const name = value(root,"title").slice(0,100) || profile.name;
  for (const item of children(root,"entry")) {
    const id = value(item,"videoId");
    const published = Date.parse(value(item,"published"));
    if (!/^[A-Za-z0-9_-]{11}$/.test(id) || !recent(published,now)) continue;
    videos.push({
      id, title:value(item,"title").slice(0,400), link:"https://www.youtube.com/watch?v=" + id,
      authorId:profile.id, channel:name, publishedAt:new Date(published).toISOString(), kind:profile.kind,
    });
  }
  if (!videos.length) throw new Error("No valid videos within 90 days");
  return { videos:videos.sort(newest).slice(0,8), name };
}

export async function probe(parsed, read) {
  if (parsed.type === "profile" && parsed.network === "youtube" && parsed.channelId) {
    const id = parsed.channelId;
    const profile = channelProfile({channelId:id,name:parsed.name,handle:parsed.handle},parsed.kind);
    const {videos,name} = youtubeFeed(profile, await read("https://www.youtube.com/feeds/videos.xml?channel_id=" + id));
    return {profile:{...profile,name}, videos};
  }
  if (parsed.type === "profile" && parsed.network === "bluesky") {
    const posts = readBluesky(parsed, await read(blueskyRequest(parsed.handle)));
    if (!posts.length) throw new Error("No original posts within 90 days");
    return {profile:{...parsed,feed:"bluesky"}, posts};
  }
  return {profile:parsed};
}

export async function archive(read) {
  const parsed = parseSwe(await read(SWE_URL));
  return { ...emptyBoard(definitions.find(def => def.kind === "swe")), ...parsed,
    rows: parsed.rows.sort((a,b) => b.score - a.score), fetchedAt:new Date().toISOString() };
}

export async function workers(items, operation) {
  let next = 0;
  await Promise.all(Array.from({length:Math.min(3,items.length)}, async () => {
    while (next < items.length) await operation(items[next++]);
  }));
}
