import os from "node:os";
import { registerLibrary, refreshSocial } from "./library.js";
import { MODELS, recommend } from "./shared/models.js";
import { preferences } from "./sources.js";
import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import http from "node:http";
import fs from "node:fs";

import {
  getDb,
  getRankedModels,
  getNews,
  saveMyStack,
  getLatestBriefing,
  getNotificationPrefs,
  saveNotificationPrefs,
  upsertModels,
  deleteModelsBySlugs,
  listModelSlugs,
  upsertNews,
  clearNewsWithHtml,
  clearLatestBriefingUpgrade,
  upsertVideos,
  getVideos,
  setMeta,
  getMeta,
} from "./db.js";
import { fetchArtificialAnalysisModels } from "./fetchers/artificial-analysis.js";
import { liveModels } from "./shared/measurements.js";
import { enrichAccessibility } from "./fetchers/huggingface-access.js";
import { fetchAllNews } from "./fetchers/rss-aggregator.js";
import { fetchCreatorVideos, fetchCompanyVideos, getConfiguredYouTubeChannels, getVideoFetchHealth } from "./fetchers/youtube-channels.js";
import { buildRankingsSnapshot, detectLeaderChanges } from "./rankings.js";
import { evaluatePollHealth, recordSuccessfulPoll } from "./poll-health.js";
import {
  updateStackSuggestion,
  applyUpgradeSuggestion,
  dismissUpgradeSuggestion,
  applyEntrySuggestion,
  dismissEntrySuggestion,
  addRoleGapToStack,
  dismissRoleGap,
} from "./my-stack.js";
import {
  generateBriefing,
  getCachedBriefing,
  curateAiPicksAllPeriods,
  getAnalystStatus,
  getAnalystOutcome,
} from "./analyst/engine.js";
import { notifyFromEvent } from "./notifications.js";
import { runChat } from "./chat/engine.js";
import { listAvailableModels } from "./chat/models.js";
import { resolveSearchBackend } from "./chat/search-agent.js";
import type { ChatMessage } from "./chat/types.js";
import { initTheme, getTheme, reloadTheme, onThemeChange, stopTheme } from "./theme.js";
import type { ChangeEvent, NewsItem, NewsPeriod, StackRole, WsMessage } from "./types.js";
import { isNewsPeriod } from "./types.js";
import { getLocalAIStatus, initializeLocalAI, setupLocalAI, cancelLocalAISetup, stopLocalAI, runtimeSpec } from "./local-ai/index.js";
import { getPublicBenchmarks, refreshPublicBenchmarks, startPublicBenchmarkPolling, stopPublicBenchmarkPolling } from "./benchmarks/public-sources.js";
import { registerYouTubeChannelRoutes } from "./youtube/routes.js";


const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Dev-only .env: the first readable candidate wins. The desktop app injects
// keys from its own config.json instead and never ships a .env.
const ENV_CANDIDATES = [
  process.env.AI_PULSE_ENV_FILE,
  // Standalone/dev runs only: the desktop app always sets AI_PULSE_RESOURCE_DIR
  // and injects keys from its own config.json instead of any .env on disk.
  ...(process.env.AI_PULSE_RESOURCE_DIR
    ? []
    : [path.join(process.cwd(), ".env"), path.join(__dirname, "..", "..", "..", ".env")]), // packages/server/{src,dist} -> repo root
].filter((p): p is string => Boolean(p));
for (const candidate of ENV_CANDIDATES) {
  if (!fs.existsSync(candidate)) continue;
  dotenv.config({ path: candidate });
  console.log(`[Env] Loaded ${candidate}`);
  break;
}

/** App version for /api/health: the desktop app passes its own; standalone reads package.json. */
function resolveVersion(): string {
  if (process.env.AI_PULSE_VERSION) return process.env.AI_PULSE_VERSION;
  for (const candidate of [path.join(__dirname, "..", "package.json"), path.join(__dirname, "..", "..", "package.json")]) {
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, "utf8")) as { name?: string; version?: string };
      if (parsed.name?.includes("ai-pulse") && parsed.version) return parsed.version;
    } catch {
      /* try the next one */
    }
  }
  return "unknown";
}
const APP_VERSION = resolveVersion();

const PORT = Number(process.env.PORT) || 3847;
// Loopback only by default: the API carries no auth, and on Linux nothing
// else stands between it and the LAN. Set AI_PULSE_BIND_HOST=0.0.0.0 to expose it.
const BIND_HOST = process.env.AI_PULSE_BIND_HOST || "127.0.0.1";
const AA_KEY = process.env.AI_PULSE_RANKING_SOURCE === "livebench" ? undefined : process.env.AA_API_KEY;
const TAVILY_KEY = process.env.TAVILY_API_KEY;
const AA_POLL = Number(process.env.AA_POLL_INTERVAL_MS) || 7_200_000;
const RSS_POLL = Number(process.env.RSS_POLL_INTERVAL_MS) || 1_200_000;
const YT_POLL = Number(process.env.YT_POLL_INTERVAL_MS) || 1_800_000;
const webRoot = process.env.AI_PULSE_WEB_DIR ?? path.join(__dirname, "..", "..", "web");
const analystEnv = {};
const chatEnv = { tavilyKey: TAVILY_KEY };

getDb();
initTheme();
onThemeChange((theme) => broadcast({ type: "theme", payload: { name: theme.name, version: theme.version, available: theme.available } }));

const app = express();
const ALLOWED_ORIGINS = new Set([`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`]);
app.use(cors({ origin: [...ALLOWED_ORIGINS] }));
// CORS only governs reads; a cross-site page can still fire simple POSTs at
// loopback. Reject mutating requests whose Origin is not ours (non-browser
// clients such as curl or the bar widget send no Origin and pass).
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (loopback(BIND_HOST) && !ALLOWED_ORIGINS.has("http://" + req.headers.host)) {
    res.status(403).json({ error: "unrecognized local host" });
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS" && origin && !ALLOWED_ORIGINS.has(origin)) {
    res.status(403).json({ error: "cross-origin request rejected" });
    return;
  }
  next();
});
app.use(express.json({ limit: "64kb" }));
app.use((_req, res, next) => {
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws://127.0.0.1:" + PORT + " ws://localhost:" + PORT + "; frame-src https://www.youtube-nocookie.com https://www.tiktok.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  next();
});
app.use("/shared", express.static(path.join(webRoot, "shared")));
app.use("/shared", express.static(path.join(__dirname, "..", "dist", "shared")));
registerLibrary(app);

app.use(express.static(webRoot));

const server = http.createServer(app);
const wss = new WebSocketServer({
  server,
  path: "/ws",
  // Same rule for the socket upgrade: browsers always send Origin on WS.
  verifyClient: ({ origin, req }: { origin: string; req: http.IncomingMessage }) => (!origin || ALLOWED_ORIGINS.has(origin)) &&
    (!loopback(BIND_HOST) || ALLOWED_ORIGINS.has("http://" + req.headers.host)),
});

const clients = new Set<WebSocket>();

function broadcast(msg: WsMessage): void {
  const data = JSON.stringify(msg);
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) client.send(data);
  }
}

wss.on("connection", (ws) => {
  clients.add(ws);
  ws.on("close", () => clients.delete(ws));
  ws.send(
    JSON.stringify({
      type: "status",
      payload: { connected: true, models: getRankedModels().length },
    } satisfies WsMessage),
  );
});

// Omarchy theme bridge: the dashboard and the leaderboard link /theme.css after
// their own stylesheet; it is empty when no Omarchy palette is available.
app.get("/theme.css", (_req, res) => {
  // Express derives the ETag from the body, so a palette swapped while the
  // server was down never revalidates as "unchanged".
  res.type("text/css").set("Cache-Control", "no-cache").send(getTheme().css);
});
app.get("/api/theme", (_req, res) => {
  const { css: _css, ...info } = getTheme();
  res.json(info);
});
app.post("/api/theme/reload", (_req, res) => {
  const { css: _css, ...info } = reloadTheme();
  res.json(info);
});

function localAIResponse() {
  const local = getLocalAIStatus();
  const runtime = runtimeSpec(process.platform, process.arch);
  return {
    ...local,
    state: getMeta("local_ai_paused") === "1" ? "paused" : local.state,
    installed: Boolean(local.model && local.runtime) || getMeta("local_ai_paused") === "1",
    model: local.model ? { ...local.model, name: local.model.label, bytes: local.model.sizeBytes } : null,
    profiles: Object.entries(MODELS)
      .filter(([id]) => id !== "efficient" || runtime?.version === "b13304")
      .map(([id, m]) => ({ id, modelId:m.id, name: m.label, bytes: m.sizeBytes, minRam: m.minRamBytes,
        quantization: m.quantization, license: m.license, source: m.source, usage: m.usage })),
    runtimeBytes: runtime?.sizeBytes ?? null,
    recommendedProfile: recommend(local.capability.ramBytes, os.freemem()),
    hardware: {
      memoryGB: Math.round(local.capability.ramBytes / 1024 ** 3),
      cpus: local.capability.cpuCores,
      platform: process.platform,
      arch: process.arch,
      supported: Boolean(runtimeSpec(process.platform, process.arch)),
    },
  };
}

app.get("/api/local-ai", (_req, res) => res.json(localAIResponse()));
app.post("/api/local-ai/setup", (req, res) => {
  const local = localAIResponse();
  const profile = req.body?.profile === "auto" ? local.recommendedProfile : req.body?.profile;
  if (!local.profiles.some(p => p.id === profile) || req.body?.download !== true ||
      !req.is("application/json") || !loopback(req.socket.remoteAddress)) {
    res.status(400).json({ error: "Choose a supported model and confirm its download on this device." });
    return;
  }
  setMeta("local_ai_paused", "0");
  void setupLocalAI({ profile })
    .catch((error) => console.warn("[Local AI] Setup failed:", error.message));
  res.status(202).json(localAIResponse());
});
app.post("/api/local-ai/cancel", (_req, res) => {
  cancelLocalAISetup();
  res.json(localAIResponse());
});
function loopback(address?: string) {
  return ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(address ?? "");
}
app.post("/api/local-ai/pause", async (req, res) => {
  if (!loopback(req.socket.remoteAddress)) return void res.sendStatus(403);
  try {
    setMeta("local_ai_paused", "1");
    cancelLocalAISetup();
    await stopLocalAI();
    res.json(localAIResponse());
  } catch { res.status(503).json({error:"Unable to pause the local model."}); }
});
app.post("/api/local-ai/resume", (req, res) => {
  if (!loopback(req.socket.remoteAddress)) return void res.sendStatus(403);
  setMeta("local_ai_paused", "0");
  void initializeLocalAI();
  res.json(localAIResponse());
});
registerYouTubeChannelRoutes(app);

app.get("/api/health", (_req, res) => {
  const health = evaluatePollHealth(AA_POLL);
  const analyst = getAnalystStatus(analystEnv);
  res.json({
    ok: true,
    app: "ai-pulse",
    version: APP_VERSION,
    pid: process.pid,
    port: PORT,
    models: getRankedModels().length,
    poll: health,
    analyst: {
      ...analyst,
      lastOutcome: getAnalystOutcome(),
    },
    newsUpdatedAt: getMeta("news_last_poll"),
    videosUpdatedAt: getMeta("videos_last_poll"),
    videoSources: getVideoFetchHealth(),
    localAI: localAIResponse(),
    refreshing: { benchmarks: benchmarkLock.running, videos: videosLock.running },
  });
});

app.get("/api/rankings", (_req, res) => {
  try {
    const models = getRankedModels();
    res.json(buildRankingsSnapshot(models));
  } catch (err) {
    console.error("[API] /api/rankings failed:", err);
    res.status(503).json({ error: "temporarily unavailable" });
  }
});

app.get("/api/benchmarks", (_req, res) => {
  res.json(getPublicBenchmarks());
});
app.post("/api/benchmarks/refresh", async (_req, res) => {
  try {
    await refreshPublicBenchmarks();
    const payload = getPublicBenchmarks();
    broadcast({ type: "public_benchmarks", payload });
    if (!AA_KEY) void runBenchmarkPoll();
    res.json(payload);
  } catch (error) {
    console.warn("[Public Benchmarks] Refresh failed:", (error as Error).message);
    res.status(503).json({ error: "Public benchmark refresh is temporarily unavailable", ...getPublicBenchmarks() });
  }
});

app.get("/api/news", (req, res) => {
  try {
    const category = (req.query.category as string) ?? "all";
    const rawPeriod = (req.query.period as string) ?? "all";
    const period: NewsPeriod = isNewsPeriod(rawPeriod) ? rawPeriod : "all";
    const view = ((req.query.view as string) ?? "all") as "all" | "ai_pick";
    const limit = Number(req.query.limit) || 50;
    res.json({
      items: getNews(limit, category, period, view,
        typeof req.query.source === "string" ? req.query.source.slice(0,160) : "",
        typeof req.query.q === "string" ? req.query.q.slice(0,160) : ""),
      updatedAt: getMeta("news_last_poll"),
      period,
      view,
    });
  } catch (err) {
    console.error("[API] /api/news failed:", err);
    res.status(503).json({ error: "temporarily unavailable", items: [], updatedAt: null });
  }
});

let newsCoreInFlight: Promise<NewsItem[]> | null = null;
let newsEnrichRunning = false;

app.post("/api/news/refresh", async (_req, res) => {
  try {
    // Refresh only waits for RSS ingest; AI pick enrichment continues in the background.
    const newItems = await pollNewsCore();
    scheduleNewsEnrichment(newItems);
    res.json({
      ok: true,
      updatedAt: getMeta("news_last_poll"),
      items: getNews(50),
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.get("/api/videos", (req, res) => {
  try {
    const limit = Number(req.query.limit) || 40;
    const rawKind = (req.query.kind as string) ?? "creator";
    const kind = rawKind === "company" || rawKind === "all" ? rawKind : "creator";
    res.json({
      items: getVideos(limit, kind),
      updatedAt: getMeta(kind === "all" ? "videos_last_poll" : `videos_${kind}_last_poll`),
    });
  } catch (err) {
    console.error("[API] /api/videos failed:", err);
    res.status(503).json({ error: "temporarily unavailable", items: [], updatedAt: null });
  }
});

app.get("/api/briefing", (_req, res) => {
  try {
    res.json(getCachedBriefing());
  } catch (err) {
    console.error("[API] /api/briefing failed:", err);
    res.status(503).json({ error: "temporarily unavailable" });
  }
});

app.post("/api/briefing/refresh", async (_req, res) => {
  try {
    const briefing = await runAnalyst({ type: "manual", details: {} });
    res.json(briefing);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.get("/api/stack", (_req, res) => {
  const { profile } = updateStackSuggestion(getRankedModels());
  res.json(profile);
});

app.put("/api/stack", (req, res) => {
  const body = req.body ?? {};
  const entries = Array.isArray(body.entries)
    ? body.entries.map((e: Record<string, unknown>) => ({
        ...e,
        suggestedUpgradeDismissed: false,
      }))
    : undefined;
  saveMyStack({ ...body, entries });
  const { profile } = updateStackSuggestion(getRankedModels());
  broadcast({ type: "stack", payload: profile });
  res.json(profile);
});

app.post("/api/stack/apply-suggestion", (_req, res) => {
  const updated = applyUpgradeSuggestion();
  const briefing = clearLatestBriefingUpgrade();
  broadcast({ type: "stack", payload: updated });
  if (briefing) broadcast({ type: "briefing", payload: briefing });
  res.json(updated);
});

app.post("/api/stack/dismiss-suggestion", (_req, res) => {
  const updated = dismissUpgradeSuggestion();
  const briefing = clearLatestBriefingUpgrade();
  broadcast({ type: "stack", payload: updated });
  if (briefing) broadcast({ type: "briefing", payload: briefing });
  res.json(updated);
});

app.post("/api/stack/entries/:id/apply-suggestion", (req, res) => {
  const updated = applyEntrySuggestion(req.params.id);
  const briefing = clearLatestBriefingUpgrade();
  broadcast({ type: "stack", payload: updated });
  if (briefing) broadcast({ type: "briefing", payload: briefing });
  res.json(updated);
});

app.post("/api/stack/entries/:id/dismiss-suggestion", (req, res) => {
  const updated = dismissEntrySuggestion(req.params.id);
  const briefing = clearLatestBriefingUpgrade();
  broadcast({ type: "stack", payload: updated });
  if (briefing) broadcast({ type: "briefing", payload: briefing });
  res.json(updated);
});

app.post("/api/briefing/dismiss-upgrade", (_req, res) => {
  const briefing = clearLatestBriefingUpgrade();
  dismissUpgradeSuggestion();
  if (briefing) broadcast({ type: "briefing", payload: briefing });
  res.json(briefing ?? { upgradeSuggestion: null, upgradeSlug: null });
});

app.post("/api/stack/role-gaps/:role/add", (req, res) => {
  const role = req.params.role as StackRole;
  if (!["primary", "secondary", "free"].includes(role)) {
    res.status(400).json({ error: "Invalid role" });
    return;
  }
  const updated = addRoleGapToStack(role, getRankedModels());
  broadcast({ type: "stack", payload: updated });
  res.json(updated);
});

app.post("/api/stack/role-gaps/:role/dismiss", (req, res) => {
  const role = req.params.role as StackRole;
  if (!["primary", "secondary", "free"].includes(role)) {
    res.status(400).json({ error: "Invalid role" });
    return;
  }
  const updated = dismissRoleGap(role, getRankedModels());
  broadcast({ type: "stack", payload: updated });
  res.json(updated);
});

app.get("/api/notifications/prefs", (_req, res) => {
  res.json(getNotificationPrefs());
});

app.put("/api/notifications/prefs", (req, res) => {
  res.json(saveNotificationPrefs(req.body));
});

app.get("/api/models", (_req, res) => {
  res.json(getRankedModels().map((m) => ({ slug: m.slug, name: m.name, creator: m.creator })));
});

app.get("/api/chat/models", (_req, res) => {
  const models = listAvailableModels(chatEnv);
  const searchBackend = resolveSearchBackend(chatEnv);
  res.json({
    models: models.map((m) => ({
      id: m.id,
      label: m.label,
      provider: m.provider,
      description: m.description,
    })),
    searchBackend,
    searchEnabled: searchBackend !== "none",
  });
});

app.post("/api/chat", async (req, res) => {
  try {
    const modelId = typeof req.body?.modelId === "string" ? req.body.modelId : "";
    const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    if (!modelId) {
      res.status(400).json({ error: "modelId is required" });
      return;
    }
    const messages: ChatMessage[] = rawMessages
      .filter(
        (m: unknown): m is { role: string; content: string } =>
          Boolean(m) &&
          typeof m === "object" &&
          typeof (m as { role?: unknown }).role === "string" &&
          typeof (m as { content?: unknown }).content === "string",
      )
      .map((m: { role: string; content: string }) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.content.slice(0, 8000),
      }))
      .slice(-20);

    if (messages.length === 0 || messages[messages.length - 1]?.role !== "user") {
      res.status(400).json({ error: "messages must end with a user message" });
      return;
    }

    const available = listAvailableModels(chatEnv);
    if (!available.some((m) => m.id === modelId)) {
      res.status(400).json({
        error: "The local model is not ready. Open Settings → Local AI to complete setup.",
      });
      return;
    }

    const result = await runChat({ modelId, messages, env: chatEnv, searchWeb:req.body?.searchWeb === true });
    res.json(result);
  } catch (err) {
    console.warn("[Chat]", (err as Error).message);
    res.status(500).json({ error: (err as Error).message });
  }
});

app.get("/widget", (_req, res) => {
  res.sendFile(path.join(webRoot, "widget.html"));
});

let lastNewSlugs: string[] = [];
let lastLeaderChanges: string[] = [];

async function pollBenchmarks(): Promise<void> {
  console.log("[Poll] Fetching benchmarks...");
  try {
    // One complete evidence source per snapshot. A configured AA API
    // failure cannot trigger a silent change of scale to LiveBench.
    let raw;
    if (AA_KEY) {
      raw = await fetchArtificialAnalysisModels(AA_KEY);
    } else {
      await refreshPublicBenchmarks();
      const payload = getPublicBenchmarks();
      broadcast({ type:"public_benchmarks", payload });
      const board = payload.boards.find(b => b.id === "livebench");
      if (!board || board.stale || board.error) throw new Error(board?.error || "LiveBench unavailable");
      raw = liveModels(board);
      if (getRankedModels()[0]?.fetchedAt === board.fetchedAt && !getMeta("aa_error")) return;
    }
    const liveSlugs = new Set(raw.map(m => m.slug));
    const previous = getRankedModels();
    const baseline = !previous.length || previous[0].indexVersion !== raw[0].indexVersion;
    const newSlugs = getDb().transaction(() => {
      const added = upsertModels(raw);
      deleteModelsBySlugs(listModelSlugs().filter(slug => !liveSlugs.has(slug)));
      setMeta("aa_error", "");
      recordSuccessfulPoll();
      return baseline ? [] : added;
    })();
    const snapshot = buildRankingsSnapshot(getRankedModels(), AA_POLL);
    // A new protocol (or migration to configuration IDs) is a fresh baseline,
    // not a sudden change of performance or hundreds of new launches.
    const changes = detectLeaderChanges(snapshot.winners);
    const leaderChanges = baseline ? [] : changes;

    lastNewSlugs = newSlugs;
    lastLeaderChanges = leaderChanges;

    const { profile: stack, newlySuggested, newRoleGaps } = updateStackSuggestion(getRankedModels());
    broadcast({ type: "rankings", payload: snapshot });
    broadcast({ type: "stack", payload: stack });

    if (AA_KEY) void enrichAccessibility(raw, 40)
      .then(() => {
        if (getRankedModels()[0]?.fetchedAt !== raw[0].fetchedAt) return;
        upsertModels(raw);
        broadcast({ type: "rankings", payload: buildRankingsSnapshot(getRankedModels(), AA_POLL) });
      })
      .catch((err) => console.warn("[Poll] Accessibility enrichment failed:", (err as Error).message));

    for (const { candidate, entry } of newlySuggested) {
      notifyFromEvent({
        type: "upgrade_suggestion",
        details: {
          message: candidate.reason,
          fingerprint: `upgrade:${entry.id}:${candidate.slug}`,
        },
      });
    }
    for (const gap of newRoleGaps) {
      notifyFromEvent({
        type: "upgrade_suggestion",
        details: {
          message: gap.reason,
          fingerprint: `role_gap:${gap.role}:${gap.modelSlug}`,
        },
      });
    }

    const events: ChangeEvent[] = [];
    if (newSlugs.length > 0) {
      events.push({ type: "new_model", details: { slugs: newSlugs } });
      notifyFromEvent({ type: "new_model", details: { slugs: newSlugs } }, snapshot.models);
    }
    if (leaderChanges.length > 0) {
      events.push({ type: "leader_change", details: { changes: leaderChanges } });
      notifyFromEvent({ type: "leader_change", details: { changes: leaderChanges } }, snapshot.models);
    }

    if (baseline || events.length > 0 || !getLatestBriefing()) {
      try {
        await runAnalyst(events[0] ?? { type: "manual", details: {} });
      } catch (err) {
        console.warn("[Poll] Analyst after benchmarks failed:", (err as Error).message);
      }
    }
  } catch (err) {
    setMeta("aa_error", (AA_KEY ? "Artificial Analysis API" : "LiveBench") +
      " refresh failed. Showing the last complete snapshot if available.");
    console.error("[Poll] Benchmark fetch failed:", err);
    const health = evaluatePollHealth(AA_POLL);
    if (health.warning) console.warn(`[Poll Health] ${health.warning}`);
    broadcast({ type: "rankings", payload: buildRankingsSnapshot(getRankedModels(), AA_POLL) });
  }
}

async function pollNewsCore(): Promise<NewsItem[]> {
  if (newsCoreInFlight) return newsCoreInFlight;

  newsCoreInFlight = (async () => {
    console.log("[Poll] Fetching RSS...");
    const { items, feedsOk, feedsFailed, health } = await fetchAllNews();
    setMeta("feed_health", JSON.stringify(health));
    const muted = new Set(preferences().mutedFeeds);
    const newItems = upsertNews(items.filter(item => !muted.has(item.source)));

    // Only bump freshness when at least one feed succeeded; keep prior stamp on total failure.
    if (feedsOk > 0) {
      setMeta("news_last_poll", new Date().toISOString());
    } else if (feedsFailed > 0) {
      console.warn("[Poll] All RSS feeds failed — keeping previous news freshness stamp");
    }

    const feed = getNews(50);
    broadcast({ type: "news", payload: { items: feed, updatedAt: getMeta("news_last_poll") } });
    return newItems;
  })().finally(() => {
    newsCoreInFlight = null;
  });

  return newsCoreInFlight;
}

async function pollNewsEnrichment(newItems: NewsItem[]): Promise<void> {
  console.log("[Poll] News enrichment starting…");
  const high = newItems.filter((n) => n.relevanceScore >= 80);
  if (high.length > 0) {
    const top = high[0];
    try {
      notifyFromEvent({
        type: "high_news",
        details: { title: top.title, source: top.source, id: top.id },
      });
    } catch (err) {
      console.warn("[Poll] High-news notify failed:", (err as Error).message);
    }
    try {
      await runAnalyst({ type: "high_news", details: { title: top.title } });
    } catch (err) {
      console.warn("[Poll] Analyst after high news failed:", (err as Error).message);
    }
  }

  try {
    const periods: NewsPeriod[] = ["hour", "12h", "today", "week", "month"];
    const picksByPeriod = await curateAiPicksAllPeriods(periods, analystEnv);
    broadcast({ type: "ai_picks", payload: picksByPeriod });
    console.log("[Poll] News enrichment done");
  } catch (err) {
    console.warn("[AI Pick] Curation failed:", (err as Error).message);
  }
}

function scheduleNewsEnrichment(newItems: NewsItem[]): void {
  if (newsEnrichRunning) {
    console.log("[Poll] Skipping news enrichment — already in progress");
    return;
  }
  newsEnrichRunning = true;
  void pollNewsEnrichment(newItems)
    .catch((err) => console.warn("[Poll] News enrichment failed:", (err as Error).message))
    .finally(() => {
      newsEnrichRunning = false;
    });
}

async function pollNews(): Promise<void> {
  const newItems = await pollNewsCore();
  scheduleNewsEnrichment(newItems);
}

async function pollVideos(): Promise<void> {
  console.log("[Poll] Fetching YouTube creators and company channels...");
  try {
    const [creatorsResult, companiesResult] = await Promise.allSettled([
      fetchCreatorVideos(),
      fetchCompanyVideos(),
      refreshSocial().then(() => []),
    ]);

    if (creatorsResult.status === "rejected") {
      console.error("[Poll] YouTube creator fetch failed:", creatorsResult.reason);
    }
    if (companiesResult.status === "rejected") {
      console.error("[Poll] YouTube company fetch failed:", companiesResult.reason);
    }

    const creatorVideos = creatorsResult.status === "fulfilled" ? creatorsResult.value : [];
    const companyVideos = companiesResult.status === "fulfilled" ? companiesResult.value : [];
    if (creatorsResult.status === "rejected" && companiesResult.status === "rejected") return;

    const activeVideoItems = (items: typeof creatorVideos, kind: "creator" | "company") => {
      const active = getConfiguredYouTubeChannels(kind);
      return items.filter((item) => active.some((channel) => item.channelHandle === channel.handle || item.channelHandle === channel.channelId));
    };
    // A channel may be removed while Promise.allSettled waits for the other
    // kind. Recheck subscriptions immediately before touching SQLite.
    const newCreatorVideos = upsertVideos(activeVideoItems(creatorVideos, "creator"));
    const newCompanyVideos = upsertVideos(activeVideoItems(companyVideos, "company"));
    const videoStates = [getVideoFetchHealth("creator"), getVideoFetchHealth("company")].flat().filter(Boolean);
    if (videoStates.some((health) => health && health.succeeded > 0)) {
      setMeta("videos_last_poll", new Date().toISOString());
    }
    for (const kind of ["creator", "company"] as const) {
      const health = getVideoFetchHealth(kind);
      if (health && !Array.isArray(health) && health.succeeded > 0 && health.lastSuccessAt) {
        setMeta(`videos_${kind}_last_poll`, health.lastSuccessAt);
      }
    }
    broadcast({
      type: "videos",
      payload: {
        items: getVideos(40, "creator"),
        companyItems: getVideos(40, "company"),
        updatedAt: getMeta("videos_last_poll"),
      },
    });

    // Interleave both kinds by publishedAt so neither monopolizes the combined cap of 5.
    const candidates = [
      ...newCreatorVideos.map((v) => ({ ...v, kind: "creator" as const })),
      ...newCompanyVideos.map((v) => ({ ...v, kind: "company" as const })),
    ]
      .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
      .slice(0, 5);
    for (const v of candidates) {
      notifyFromEvent({
        type: "new_video",
        details: { id: v.id, title: v.title, channel: v.channel },
      });
    }
  } catch (err) {
    console.error("[Poll] YouTube fetch failed:", err);
  }
}

async function runAnalyst(trigger: ChangeEvent) {
  const models = getRankedModels();
  const briefing = await generateBriefing(
    {
      newModelSlugs: lastNewSlugs,
      leaderChanges: lastLeaderChanges,
      topNews: getNews(10),
      models,
    },
    analystEnv,
  );

  broadcast({ type: "briefing", payload: briefing });
  return briefing;
}

async function bootstrap(): Promise<void> {
  const removed = clearNewsWithHtml();
  if (removed > 0) console.log(`[News] Cleared ${removed} items with raw HTML`);
  if (preferences().automatic) await Promise.all([runBenchmarkPoll(), pollNews(), runVideoPoll()]);
  if (!getLatestBriefing()) {
    try {
      await runAnalyst({ type: "manual", details: {} });
    } catch (err) {
      console.warn("[Bootstrap] Initial briefing failed:", (err as Error).message);
    }
  }
  console.log(`[Bootstrap] Ready at http://localhost:${PORT} (background enrichment may still finish)`);
}

function withPollGuard(name: string, lock: { running: boolean }, fn: () => Promise<void>): () => Promise<void> {
  return async () => {
    if (lock.running) {
      console.log(`[Poll] Skipping ${name} — already in progress`);
      return;
    }
    lock.running = true;
    try {
      await fn();
    } catch (err) {
      console.error(`[Poll] ${name} failed:`, err);
    } finally {
      lock.running = false;
    }
  };
}

const benchmarkLock = { running: false };
const newsLock = { running: false };
const videosLock = { running: false };
const runBenchmarkPoll = withPollGuard("benchmarks", benchmarkLock, pollBenchmarks);
const runVideoPoll = withPollGuard("videos", videosLock, pollVideos);
let lastManualBenchmark = 0;
let lastManualVideo = 0;
app.post("/api/rankings/refresh", (_req, res) => {
  if (!benchmarkLock.running && Date.now() - lastManualBenchmark >= 60_000) {
    lastManualBenchmark = Date.now();
    void runBenchmarkPoll();
  }
  res.status(202).json({ refreshing: benchmarkLock.running });
});
app.post("/api/videos/refresh", (_req, res) => {
  if (!videosLock.running && Date.now() - lastManualVideo >= 60_000) {
    lastManualVideo = Date.now();
    void runVideoPoll();
  }
  res.status(202).json({ refreshing: videosLock.running });
});


const timers: NodeJS.Timeout[] = [
  setInterval(() => { if (preferences().automatic) void runBenchmarkPoll(); }, AA_POLL),
  setInterval(() => { if (preferences().automatic) void withPollGuard("news", newsLock, pollNews)(); }, RSS_POLL),
  setInterval(() => { if (preferences().automatic) void runVideoPoll(); }, YT_POLL),
  setInterval(() => {
    const health = evaluatePollHealth(AA_POLL);
    if (health.stale) {
      console.warn(`[Poll Health] ${health.warning}`);
      try {
        broadcast({ type: "rankings", payload: buildRankingsSnapshot(getRankedModels(), AA_POLL) });
      } catch (err) {
        console.error("[Poll Health] Broadcast failed:", err);
      }
    }
  }, Math.min(AA_POLL / 4, 30 * 60_000)),
];

// Graceful shutdown: the desktop supervisor sends SIGTERM (POSIX) and Ctrl-C
// sends SIGINT. Stop polling, drop clients, and close SQLite so the WAL is
// checkpointed instead of being left for the next open to recover.
let shuttingDown = false;
async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Server] ${signal} received — shutting down`);
  for (const t of timers) clearInterval(t);
  stopTheme();
  stopPublicBenchmarkPolling();
  cancelLocalAISetup();
  await stopLocalAI();
  for (const client of clients) client.terminate();
  wss.close();
  server.close();
  try {
    getDb().close();
  } catch (err) {
    console.error("[Server] DB close failed:", err);
  }
  // Don't wait on lingering keep-alive sockets or in-flight fetches.
  setTimeout(() => process.exit(0), 500).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

server.on("error", (err) => {
  const code = (err as NodeJS.ErrnoException).code;
  console.error(`[Server] Listen error${code ? ` (${code})` : ""}: ${err.message}`);
  // Exit non-zero so the desktop supervisor restarts us (with backoff) instead
  // of leaving an unhandled 'error' event to crash the process.
  process.exit(1);
});

server.listen(PORT, BIND_HOST, () => {
  console.log(`AI Pulse server v${APP_VERSION} running at http://${BIND_HOST}:${PORT}`);
  if (getMeta("local_ai_paused") !== "1") Promise.resolve(initializeLocalAI()).catch((err) => console.warn("[Local AI] Initialization:", err.message));
  if (AA_KEY) startPublicBenchmarkPolling(() => broadcast({ type: "public_benchmarks", payload: getPublicBenchmarks() }));
  bootstrap().catch((err) => console.error("Bootstrap failed:", err));
});
