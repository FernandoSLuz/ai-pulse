import { webUrl } from "./urls.js";

export type Kind = "creator" | "company";
export interface Profile {
  id: string;
  network: string;
  url: string;
  name: string;
  handle: string;
  kind: Kind;
  type: "profile" | "post";
  feed: "youtube" | "bluesky" | null;
  channelId?: string;
  postId?: string;
}
interface Adapter {
  label: string;
  hosts: string[];
  // The first group is the account or media ID. Only trusted constants
  // define destinations, never HTML or a URL template supplied by a user.
  handle: RegExp;
  prefix: string;
  post?: RegExp;
  reserved?: RegExp;
}
export const NETWORKS: Record<string, Adapter> = {
  youtube: {
    label: "YouTube", hosts: ["www.youtube.com","youtube.com","m.youtube.com","youtu.be"],
    handle: /^[a-z0-9_.-]{1,100}$/i, prefix: "@",
  },
  bluesky: {
    label: "Bluesky", hosts: ["bsky.app"], prefix: "profile/",
    handle: /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/i,
    post: /^profile\/([a-z0-9.-]+)\/post\/([a-z0-9]{13})$/i,
  },
  x: {
    label: "X", hosts: ["x.com","www.x.com","twitter.com","www.twitter.com","mobile.twitter.com"],
    handle: /^[a-z0-9_]{1,15}$/i, prefix: "", post: /^([a-z0-9_]{1,15})\/status\/(\d{1,22})$/i,
    reserved: /^(home|search|login|intent|i|messages|explore|settings|share|compose|notifications)$/i,
  },
  instagram: {
    label: "Instagram", hosts: ["www.instagram.com","instagram.com"],
    handle: /^(?!.*\.\.)(?!\.)[a-z0-9_.]{1,30}(?<!\.)$/i, prefix: "",
    post: /^(p|reel|tv)\/([a-z0-9_-]{3,64})$/i, reserved: /^(p|reel|tv|accounts|explore|stories|direct|reels)$/i,
  },
  tiktok: {
    label: "TikTok", hosts: ["www.tiktok.com","tiktok.com"], handle: /^[a-z0-9_.]{2,24}(?<!\.)$/i,
    prefix: "@", post: /^@([a-z0-9_.]{2,24})\/video\/(\d{10,22})$/i,
  },
  threads: {
    label: "Threads", hosts: ["www.threads.com","threads.com","www.threads.net","threads.net"],
    handle: /^[a-z0-9_.]{1,30}$/i, prefix: "@", post: /^@([a-z0-9_.]+)\/post\/([a-z0-9_-]{3,64})$/i,
  },
  linkedin: {
    label: "LinkedIn", hosts: ["www.linkedin.com","linkedin.com"], handle: /^[a-z0-9-]{2,100}$/i, prefix: "in/",
  },
  github: {
    label: "GitHub", hosts: ["github.com","www.github.com"], handle: /^[a-z0-9][a-z0-9-]{0,38}$/i,
    prefix: "", reserved: /^(login|settings|explore|about|organizations|search|topics|sponsors|features)$/i,
  },
};

export const CHANNEL = /^UC[A-Za-z0-9_-]{22}$/;
const VIDEO = /^[a-z0-9_-]{11}$/i;

export function parseProfile(input: string, hint = "youtube", kind: Kind = "creator"): Profile {
  const raw = input.trim();
  if (!raw || raw.length > 512 || /[\s\\\u0000-\u001f\u007f]/.test(raw) ||
      /(?:^|\/)\.{1,2}(?:\/|$|\?|#)|%/i.test(raw.split(/[?#]/)[0])) {
    throw new Error("Use a direct HTTPS link or an @handle.");
  }
  if (kind !== "creator" && kind !== "company") throw new Error("Choose a collection.");
  const bareUrl = /^[a-z0-9.-]+\//i.test(raw);
  const pasted = bareUrl || raw.includes(":") || raw.includes("/");
  const url = pasted ? webUrl(bareUrl ? "https://" + raw : raw) : null;
  const network = pasted ? Object.keys(NETWORKS).find(k => NETWORKS[k].hosts.includes(url?.hostname ?? "")) : hint;
  if (!network || !Object.hasOwn(NETWORKS, network)) throw new Error("Unsupported network or invalid address.");
  const adapter = NETWORKS[network];
  const root = "https://" + adapter.hosts[0] + "/";
  const path = url?.pathname.slice(1).replace(/\/$/, "") ?? "";
  const post = adapter.post?.exec(path);
  const media = (code: string, address: string, handle = ""): Profile => ({
    id: network + ":post:" + (network === "bluesky" ? handle.toLowerCase() + ":" : "") + code, network, type: "post", postId: code, name: adapter.label + " · " + code,
    kind, url: root + address, handle, feed: null,
  });
  if (post) {
    if (network !== "instagram" && (!adapter.handle.test(post[1]) || adapter.reserved?.test(post[1]))) throw new Error("Invalid post account.");
    return media(post[2], path, network === "instagram" ? "" : "@" + post[1]);
  }
  if (network === "youtube") {
    const code = url?.hostname === "youtu.be" ? path : path === "watch" ? url?.searchParams.get("v") :
      /^(?:shorts|live|embed)\/([\w-]+)$/.exec(path)?.[1];
    if (code && VIDEO.test(code)) return media(code, "watch?v=" + code);
    if (url?.hostname === "youtu.be") throw new Error("Invalid YouTube video.");
    const feedId = url && /^(?:xml\/)?feeds\/videos\.xml$/.test(path) ? url.searchParams.get("channel_id") : null;
    const channelId = feedId && CHANNEL.test(feedId) ? feedId : url ? /^channel\/(UC[\w-]{22})(?:\/(?:videos|featured|shorts))?$/.exec(path)?.[1] : CHANNEL.test(raw) ? raw : "";
    if (channelId) return { id: "youtube:" + channelId, kind, type: "profile", network, name: channelId,
      handle: channelId, url: root + "channel/" + channelId, channelId, feed: null };
  }
  const prefix = network === "linkedin" && (url ? path.startsWith("company/") : kind === "company") ? "company/" : adapter.prefix;
  const handle = url ? (path.startsWith(prefix) ? path.slice(prefix.length) : "") : raw.replace(/^@/, "");
  const username = network === "youtube" ? handle.replace(/\/(videos|featured|shorts)$/, "") : handle;
  if (!adapter.handle.test(username) || adapter.reserved?.test(username) || /^[._-]+$/.test(username)) {
    throw new Error("Invalid " + adapter.label + " profile. Use a direct profile or supported post URL.");
  }
  const canonical = username.toLowerCase();
  return {
    id: network + ":" + prefix + canonical, kind, type: "profile", network,
    name: "@" + username, handle: "@" + username, url: root + prefix + canonical, feed: null,
  };
}

export function playerFor(profile: Profile): string | null {
  if (profile.type !== "post") return null;
  const checked = parseProfile(profile.url);
  const code = checked.postId;
  if (checked.network !== profile.network || checked.type !== "post" || !code) return null;
  if (checked.network === "youtube") return "https://www.youtube-nocookie.com/embed/" + code + "?autoplay=0&playsinline=1";
  if (checked.network === "tiktok") return "https://www.tiktok.com/player/v1/" + code + "?autoplay=0";
  return null;
}

export interface Channel { name: string; handle: string; channelId: string; }
export function channelProfile(ch: Channel, kind: Kind): Profile {
  if (!CHANNEL.test(ch.channelId)) throw new Error("Invalid YouTube ID");
  return {
    ...parseProfile(ch.channelId, "youtube", kind), name: ch.name,
    handle: ch.handle && !CHANNEL.test(ch.handle) ? "@" + ch.handle.replace(/^@/, "") : ch.channelId, feed: "youtube",
  };
}

export interface SocialPost { id: string; authorId: string; url: string; text: string; publishedAt: string; }
export function blueskyRequest(handle: string): string {
  const actor = parseProfile(handle, "bluesky");
  if (actor.network !== "bluesky" || actor.type !== "profile") throw new Error("Invalid Bluesky handle");
  return "https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=" +
    actor.handle.slice(1).toLowerCase() + "&limit=15&filter=posts_no_replies";
}
export function readBluesky(profile: Profile, data: string): SocialPost[] {
  const response = JSON.parse(data);
  if (!Array.isArray(response.feed)) throw new Error("Unrecognized Bluesky response");
  const items: SocialPost[] = [];
  for (const entry of response.feed.slice(0, 30)) {
    const post = entry?.post;
    if (!post || entry.reason || typeof post.author?.handle !== "string" ||
        ("@" + post.author.handle).toLowerCase() !== profile.handle.toLowerCase()) continue;
    const code = /^at:\/\/did:[a-z0-9:.-]+\/app\.bsky\.feed\.post\/([a-z0-9]{13})$/i.exec(post.uri)?.[1];
    const published = Date.parse(post.record?.createdAt);
    if (!code || typeof post.record?.text !== "string" || !post.record.text.trim() ||
        !Number.isFinite(published) || published > Date.now() + 300000 || published < Date.now() - 90 * 86400000) continue;
    items.push({ id: profile.id + ":" + code, authorId: profile.id, url: profile.url + "/post/" + code,
      text: post.record.text.trim().slice(0, 1000), publishedAt: new Date(published).toISOString() });
  }
  return items;
}
