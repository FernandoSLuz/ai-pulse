import { importLinks } from "./shared/transfer.js";
import { liveModels } from "./shared/measurements.js";
import { channelDirectory, resolveCatalog, newsSources, defaults, includedProfiles, library, saveProfile, updatePreferences, validateSources } from "./shared/curation.js";
import { definitions, emptyBoard } from "./shared/boards.js";
import { loadLive } from "./shared/livebench.js";
import { parseProfile } from "./shared/social.js";
import { MODELS, recommend } from "./shared/models.js";
import { dedupeByCredibility } from "./shared/news.js";
import { collapseVariants } from "./shared/variants.js";
import { computeWinners } from "./shared/winners.js";
import { archive, newsFeed, probe, workers } from "./mobile-feeds.js";
import { deviceQuestion } from "./device-chat.js";
import { device, readCache, saveCache } from "./mobile-storage.js";

const sources = validateSources(await (await fetch("/sources.json")).json());
const included = includedProfiles(sources);
let cacheError = "";
const cache = await readCache().catch(() => { cacheError = "Storage unavailable. Changes will not persist."; return {}; });
const initial = { ...defaults(), automatic:false };
const preferences = () => cache.settings ?? initial;
const entries = () => library(included, preferences());
const read = url => device("read", url);
const now = () => new Date().toISOString();
const hour = 3600000;
const age = value => value ? Date.now() - Date.parse(value) : Infinity;
const notify = (name, detail) => window.dispatchEvent(new CustomEvent(name, {detail}));
const notice = text => notify("pulse-status", text);
const newest = (a,b) => b.publishedAt.localeCompare(a.publishedAt);
const fresh = p => age(p.publishedAt) <= 90 * 24 * hour && age(p.publishedAt) >= -300000;
const inflight = new Map();
const probes = new Map();
let refreshing = false;
let connected = navigator.onLine;
async function network() {
  const prior = connected;
  connected = await device("network").catch(() => navigator.onLine);
  if (prior !== connected) notify("pulse-updated");
  showStatus();
  return connected;
}

async function save(patch) {
  try {
    await saveCache(patch);
    Object.assign(cache,patch);
    cacheError = "";
  } catch (error) {
    cacheError = error.message;
    notice("Storage unavailable");
    throw error;
  }
}

function libraryData() {
  const { labs,automatic,mutedFeeds,removed } = preferences();
  const profiles = entries();
  const active = new Set(profiles.filter(p => p.feed && !p.muted).map(p => p.id));
  return {
    entries:profiles, channels:channelDirectory(sources), automatic, mutedFeeds, labs, feeds:sources.feeds, removedCount:removed.length,
    error:cacheError, health:cache.health ?? [], errors:cache.errors ?? {}, videoHealth:[],
    posts:(cache.posts ?? []).filter(p => active.has(p.authorId) && fresh(p)),
  };
}

function combine(current, next, limit) {
  return [...new Map([...(current ?? []),...next].filter(fresh).map(item => [item.id,item])).values()]
    .sort(newest).slice(0,limit);
}

async function editLibrary(payload) {
  const {action,id,input,network,kind,label} = payload;
  if (action === "importLinks") {
    await save({settings:importLinks(input,channelDirectory(sources),included,preferences())});
  } else if (["test","add","link"].includes(action)) {
    const parsed = resolveCatalog(parseProfile(input,network,kind), channelDirectory(sources));
    const key = kind + "|" + parsed.url;
    const prior = probes.get(key);
    const result = action === "link" ? { profile:parsed } :
      action === "add" && prior && Date.now() - prior.at < 120000 ? prior.result : await probe(parsed,read);
    if (action === "test") {
      if (probes.size >= 100) probes.delete(probes.keys().next().value);
      probes.set(key,{result,at:Date.now()});
      return { profile:result.profile, recent:result.videos?.length ?? result.posts?.length ?? 0 };
    }
    const profile = { ...result.profile, name:label?.trim().slice(0,80) || result.profile.name };
    const patch = { settings:saveProfile(preferences(),included,profile) };
    if (result.posts) patch.posts = combine(cache.posts,result.posts,500);
    if (result.videos) patch.videos = combine(cache.videos,result.videos,800);
    await save(patch);
  } else {
    const patch = { settings:updatePreferences(preferences(),action,id,sources,included) };
    if (action === "remove") {
      patch.posts = (cache.posts ?? []).filter(p => p.authorId !== id);
      patch.videos = (cache.videos ?? []).filter(p => p.authorId !== id);
    }
    await save(patch);
  }
  showStatus();
  return libraryData();
}

async function refreshNews() {
  const feeds = sources.feeds.filter(f => !preferences().mutedFeeds.includes(f.source));
  const stories = [], health = [];
  await workers(feeds,async feed => {
    const check = { source:feed.source, checkedAt:now(), count:0, latest:null, error:null };
    try {
      const items = newsFeed(feed,await read(feed.url));
      stories.push(...items);
      check.count = items.length;
      check.latest = items[0]?.publishedAt ?? null;
    } catch (error) { check.error = error.message; }
    health.push(check);
  });
  const patch = {health};
  if (health.some(h => !h.error)) {
    patch.news = combine(cache.news,stories,1100);
    patch.newsAt = now();
  }
  await save(patch);
  return health.some(h => h.error);
}

async function refreshCreators() {
  const profiles = entries().filter(p => p.feed && !p.muted);
  const errors = {}, videos = [], posts = [];
  await workers(profiles,async profile => {
    try {
      const result = await probe(profile,read);
      if (!entries().some(p => p.id === profile.id && !p.muted)) return;
      videos.push(...(result.videos ?? []));
      posts.push(...(result.posts ?? []));
    } catch (error) { errors[profile.id] = error.message; }
  });
  const patch = { errors, videos:combine(cache.videos,videos,800), posts:combine(cache.posts,posts,500) };
  if (videos.length || posts.length) patch.creatorsAt = now();
  await save(patch);
  return Boolean(Object.keys(errors).length);
}

function boards() {
  return definitions.map(def => {
    const board = cache[def.id] ?? emptyBoard(def);
    return { ...board, stale:!connected || board.stale || age(board.fetchedAt) > 4 * hour };
  });
}

async function refreshBoards() {
  const results = await Promise.all(boards().map(async previous => {
    let board;
    try {
      board = previous.id === "livebench" ? await loadLive(read,previous.sourceVersion) : await archive(read);
    } catch (error) { board = { ...previous, stale:true, error:error.message }; }
    const patch = {[board.id]:board};
    if (board.id === "livebench") {
      try {
        if (board.stale) throw new Error(board.error || "LiveBench refresh failed.");
        patch.models = liveModels(board);
        patch.modelsAt = board.fetchedAt;
        patch.rankingError = null;
      } catch (error) { patch.rankingError = error.message; }
    }
    await save(patch);
    return board.stale || Boolean(patch.rankingError);
  }));
  return results.some(Boolean);
}

function rankings() {
  const testedModels = cache.models ?? [];
  const collapsed = collapseVariants(testedModels);
  return {
    ...collapsed, testedModels, testedWinners:computeWinners(testedModels), winners:computeWinners(collapsed.models),
    updatedAt:cache.modelsAt, health:{ stale:!connected || Boolean(cache.rankingError) || age(cache.modelsAt) > 4 * hour,
      warning:(!connected && "Offline · saved data") || cache.rankingError || (age(cache.modelsAt) > 4 * hour ? "Cached evaluations. Refresh to check for updates." : "") },
  };
}

function news(params) {
  const period = params.get("period") ?? "all";
  const category = params.get("category") ?? "all";
  const selected = newsSources(sources.feeds, params.get("source") || ""), query = params.get("q")?.trim().toLowerCase();
  const hours = { hour:1,"12h":12,today:24,week:168,month:720 }[period] ?? 2160;
  const muted = new Set(preferences().mutedFeeds);
  let items = dedupeByCredibility((cache.news ?? []).filter(n => fresh(n) && !muted.has(n.source) &&
    (!selected || selected.includes(n.source)) && (category === "all" || n.category === category) &&
    (!query || [n.title,n.source,n.summary].join(" ").toLowerCase().includes(query)) &&
    age(n.publishedAt) <= hour * hours));
  if (params.get("view") === "ai_pick") {
    items = items.filter(n => n.relevanceScore >= 70 || ["benchmarks","releases"].includes(n.category)).slice(0,8)
      .map(n => ({ ...n, aiPickReason:"Selected by local rules · " + n.category }));
  } else items.sort(newest);
  return { items:items.slice(0,Math.min(Number(params.get("limit")) || 50,500)), updatedAt:cache.newsAt, period };
}

function briefing() {
  const leader = cache.models?.[0];
  const latest = news(new URLSearchParams("limit=3")).items;
  const stack = savedStack();
  if (!latest.length && !leader) return null;
  return {
    createdAt:[cache.newsAt,cache.modelsAt].filter(Boolean).sort().at(-1), analystSource:"rules",
    headline:latest[0]?.title || "Latest saved benchmark results",
    breaking:latest.slice(1).map(item => item.title + " (" + item.source + ")"),
    watchList:leader ? [leader.name + " · " + leader.indexVersion + " · " + leader.intelligence.toFixed(1)] : [],
    newModels:[], yourStack:stack.entries.map(e => e.modelName).join(", ") || "No models saved yet.",
  };
}
function savedStack() {
  const stack = cache.stack ?? {entries:[],preferCursorReady:true};
  const primary = stack.entries.find(e => e.role === "primary") ?? stack.entries[0];
  return {...stack,primaryModelSlug:primary?.modelSlug ?? "",roleGaps:[]};
}

async function localStatus(op, payload) {
  const native = await device(op, payload);
  const installed = MODELS[native.installed];
  const model = installed ? {id:installed.id,name:installed.label} : null;
  const state = native.busy ? "importing" : !installed ? "unconfigured" : native.paused ? "paused" : "ready";
  return {
    state, installed:Boolean(installed), model,
    hardware:{memoryGB:(native.ram / 1024 ** 3).toFixed(1), platform:"Android", arch:native.arch, supported:native.supported},
    recommendedProfile:recommend(native.ram,native.available),
    capability:{ramBytes:native.ram}, error:native.error ? {message:native.error} : null,
    profiles:["compact","standard"].map(id => {
      const m = MODELS[id];
      return {id, modelId:m.id, name:m.label, bytes:m.sizeBytes, minRam:m.minRamBytes, license:m.license,
        source:m.source, file:m.file, usage:m.usage, quantization:m.quantization,
        fileUrl:"https://huggingface.co/" + m.repo + "/blob/" + m.revision + "/" + encodeURIComponent(m.file),
        sha256:m.sha256};
    }),
  };
}

async function chat(messages) {
  const { input, citations } = deviceQuestion(messages, cache.models ?? [],
    news(new URLSearchParams("limit=3")).items, savedStack().entries);
  const response = await device("ask",input);
  return {reply:response.reply, toolsUsed:citations.length ? ["query_pulse"] : [], citations};
}

async function selectHeadline() {
  const output = briefing();
  const stories = news(new URLSearchParams("limit=6")).items;
  if (stories.length < 2 || (await localStatus("status")).state !== "ready") return output;
  try {
    const choices = stories.map((s,i) => [i+1,s.title.slice(0,140),s.source]);
    const answer = await device("ask", "Pick one significant AI release or research result from these headlines. " +
      "Return only its number, no punctuation. " + JSON.stringify(choices));
    if (/^[1-6]$/.test(answer.reply) && stories[Number(answer.reply)-1]) {
      const selected = stories[Number(answer.reply)-1];
      output.headline = selected.title + " (" + selected.source + ")";
      output.breaking = stories.filter(item => item.id !== selected.id).slice(0,3).map(item => item.title + " (" + item.source + ")");
      output.analystSource = "local";
    }
  } catch { notice("Basic curation"); }
  return output;
}

function showStatus() {
  const failed = cache.rankingError || cache.health?.some(h=>h.error) || Object.keys(cache.errors ?? {}).length ||
    definitions.some(d => cache[d.id]?.error);
  notice(cacheError ? "Storage unavailable" : refreshing || inflight.size ? "Refreshing…" :
    !connected ? "Offline · saved data" : failed ? "Partial · see Sources" :
    preferences().automatic ? "On device" : "Manual refresh");
}

const jobs = { news:refreshNews, videos:refreshCreators, benchmarks:refreshBoards };
function refresh(key) {
  if (inflight.has(key)) return inflight.get(key);
  const job = network().then(available => available ? jobs[key]() : true).finally(() => {
    inflight.delete(key);
    showStatus();
  });
  inflight.set(key, job);
  showStatus();
  return job;
}

export async function request(path, options = {}) {
  const {pathname,searchParams} = new URL(path,location.origin);
  const body = options.body ? JSON.parse(options.body) : {};
  const method = options.method || "GET";
  switch (pathname) {
    case "/api/library": return method === "POST" ? editLibrary(body) : libraryData();
    case "/api/news": return news(searchParams);
    case "/api/videos": {
      const kind = searchParams.get("kind") ?? "creator";
      const authors = new Map(entries().filter(p => p.feed === "youtube" && !p.muted && kind === p.kind).map(p => [p.id,p]));
      const items = (cache.videos ?? []).filter(v => fresh(v) && authors.has(v.authorId))
        .slice(0,Number(searchParams.get("limit")) || 40).map(v => ({...v,channel:authors.get(v.authorId).name}));
      return {items,updatedAt:cache.creatorsAt};
    }
    case "/api/benchmarks": return {boards:boards()};
    case "/api/rankings": return rankings();
    case "/api/models": return (cache.models ?? []).map(({slug,name,creator}) => ({slug,name,creator}));
    case "/api/stack":
      if (method === "PUT") {
        const entries = body.entries.slice(0,30).map(entry => {
          const model = cache.models?.find(m => m.slug === entry.modelSlug);
          return {...entry,modelName:model?.name || entry.modelName};
        });
        await save({stack:{entries,preferCursorReady:body.preferCursorReady}});
      }
      return savedStack();
    case "/api/briefing": return briefing();
    case "/api/briefing/refresh": return selectHeadline();
    case "/api/news/refresh": await refresh("news"); return news(searchParams);
    case "/api/videos/refresh": await refresh("videos"); return {};
    case "/api/rankings/refresh": await refresh("benchmarks"); return rankings();
    case "/api/benchmarks/refresh": await refresh("benchmarks"); return {boards:boards()};
    case "/api/local-ai": return localStatus("status");
    case "/api/local-ai/setup": return localStatus("import",body.profile);
    case "/api/local-ai/pause": return localStatus("pause");
    case "/api/local-ai/resume": return localStatus("resume");
    case "/api/chat/models": {
      const local = await localStatus("status");
      return {models:local.state === "ready" ? [{id:local.model.id,label:local.model.name,description:"On device"}] : []};
    }
    case "/api/chat": return chat(body.messages);
    default: throw new Error("This operation is unavailable on Android.");
  }
}

async function refreshAll(manual) {
  if (refreshing || !manual && (!preferences().automatic || document.hidden)) return;
  if (!await network()) return;
  refreshing = true;
  const button = document.getElementById("device-refresh");
  button.disabled = true;
  button.textContent = "Refreshing…";
  showStatus();
  const due = {
    news:age(cache.newsAt) > hour/3,
    videos:age(cache.creatorsAt) > hour/2, benchmarks:boards().some(b => age(b.fetchedAt) > 2 * hour),
  };
  try {
    // Keep network requests and XML parsing bounded on low-memory phones.
    for (const key of ["benchmarks","news","videos"]) {
      if (!manual && (!preferences().automatic || document.hidden)) break;
      if (manual || due[key]) {
        await refresh(key);
        notify("pulse-updated");
      }
    }
  } catch { notice("Update incomplete"); }
  finally {
    refreshing = false;
    button.disabled = false;
    button.textContent = "Refresh all";
    showStatus();
  }
}

export function start() {
  const bar = document.getElementById("device-bar");
  bar.hidden = false;
  document.getElementById("device-refresh").onclick = () => refreshAll(true);
  document.addEventListener("click", event => {
    const anchor = event.target.closest("a");
    if (anchor) anchor.target = "_self"; // WebViewClient dispatches a user gesture to the system browser.
  },true);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void refreshAll(false); });
  for (const event of ["online","offline","pulse-resume"]) window.addEventListener(event, network);
  void network();
  setInterval(() => void refreshAll(false), 10 * 60 * 1000);
  showStatus();
  void refreshAll(false);
}
