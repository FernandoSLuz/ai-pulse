import { liveModel } from "./shared/measurements.js";
import { lookup } from "./facts.js";
import { createLibrary } from "./library.js";
import { LABS } from "./shared/curation.js";
import { externalLink as safeLink } from "./shared/urls.js";
import { boardOptions, capabilityBoard, matchesLab, usesRanking, referenceLinks, selectSuite } from "./evaluations.js";

const mobile = location.origin === "https://appassets.androidplatform.net" ? await import("./mobile.js") : null;
const sourceManager = createLibrary({ request:fetchJson, android:Boolean(mobile), localChanged:loadChatModels, changed:async () => {
  state.pages.rankings = state.pages.news = state.pages.creators = state.pages.companies = 1;
  updateSourceControls();
  renderRankings();
  await Promise.allSettled([loadNews(),loadAiPicks(),loadVideos(),loadCompanyVideos(),
    fetchJson("/api/briefing").then(value=>{state.briefing=value;renderBriefing();})]);
}});
referenceLinks(document.getElementById("reference-tests"));
const labPicker = document.getElementById("benchmark-lab");
const suitePicker = document.getElementById("benchmark-suite");
const sourcePicker = document.getElementById("news-source");
const newsSearch = document.getElementById("news-search");
for (const lab of LABS) labPicker.add(new Option(lab.name, lab.name));

const API = "";

let state = {
  rankings: null,
  news: [],
  newsUpdatedAt: null,
  newsPeriod: "all",
  aiPicks: [],
  aiPickPeriod: "today",
  videos: [],
  videosUpdatedAt: null,
  companyVideos: [],
  companyVideosUpdatedAt: null,
  briefing: null,
  stack: null,
  newsCategory: "all",
  sortKey: "intelligence",
  sortDir: "desc",
  view: "overview",
  pages: { news: 1, aipicks: 1, creators: 1, companies: 1, rankings: 1 },
  benchmarkQuery: "",
  benchmarkView: "tested",
  benchmarkAccess: "all",
  benchmarkSource: "ranked",
  publicBoards: [],
  videoKind: "creator",

};

const PAGE_SIZE = { news: 5, aipicks: 5, creators: 4, companies: 4, rankings: 10 };

function renderPager(id, key, total, size = PAGE_SIZE[key]) {
  const el = document.getElementById(id);
  if (!el) return;
  const pages = Math.max(1, Math.ceil(total / size));
  state.pages[key] = Math.min(state.pages[key], pages);
  if (pages <= 1) { el.innerHTML = ""; return; }
  el.innerHTML = `<button type="button" class="btn btn-ghost btn-sm" data-page="prev" ${state.pages[key] === 1 ? "disabled" : ""}>Previous</button><span>Page ${state.pages[key]} of ${pages}</span><button type="button" class="btn btn-ghost btn-sm" data-page="next" ${state.pages[key] === pages ? "disabled" : ""}>Next</button>`;
  el.querySelectorAll("[data-page]").forEach((button) => button.addEventListener("click", () => { state.pages[key] += button.dataset.page === "next" ? 1 : -1; ({ news: renderNews, aipicks: renderAiPicks, creators: renderCreators, companies: renderCompanyVideos, rankings: renderRankings }[key])(); }));
}

function pageItems(items, key) {
  const size = PAGE_SIZE[key];
  state.pages[key] = Math.min(state.pages[key], Math.max(1, Math.ceil(items.length / size)));
  const start = (state.pages[key] - 1) * size;
  return items.slice(start, start + size);
}

const VIEW_COPY = {
  overview: ["Overview", "Recent news, model updates and your saved stack."],
  news: ["News", "Latest stories by publication time, with duplicates grouped across sources."],
  videos: ["Creators", "Public feeds and links from your collection."],
  sources: ["Sources", "Choose who to follow, what to refresh and how to run local AI."],
  benchmarks: ["Benchmarks", "Choose an evaluation to compare configurations on the same task."],
};

function setView(view) {
  if (!VIEW_COPY[view]) view = "overview";
  state.view = view;
  document.body.dataset.view = view;
  document.querySelectorAll(".nav-item").forEach(item => {
    item.classList.toggle("active", item.dataset.view === view);
    if (item.dataset.view === view) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
  const [title, description] = VIEW_COPY[view];
  document.getElementById("view-title").textContent = title;
  document.getElementById("view-description").textContent = description;
  if (view === "overview" || view === "news") { renderNews(); renderAiPicks(); }
  if (view === "videos") { setVideoKind(state.videoKind); renderCreators(); renderCompanyVideos(); }
  if (view === "sources" || view === "videos") void loadLibrary();
  window.scrollTo(0, 0);
}

const SORTABLE = {
  name: { key: "name", type: "string", defaultDir: "asc", label: "Model" },
  creator: { key: "creator", type: "string", defaultDir: "asc", label: "Creator" },
  intelligence: { key: "intelligence", type: "number", defaultDir: "desc", label: "AA Intelligence Index" },
  coding: { key: "coding", type: "number", defaultDir: "desc", label: "Code" },
  math: { key: "math", type: "number", defaultDir: "desc", label: "Math" },
  priceBlended: { key: "priceBlended", type: "number", defaultDir: "asc", label: "$/1M in/out" },
  speed: { key: "speed", type: "number", defaultDir: "desc", label: "Speed" },
  accessibilityScore: { key: "accessibilityScore", type: "number", defaultDir: "desc", label: "Access" },
};


// Omarchy theme bridge: the server pushes {type:"theme"} when the palette
// changes; re-fetch /theme.css without a page reload.
function reloadThemeCss(version) {
  const link = document.getElementById("theme-css");
  if (link) link.href = "/theme.css?v=" + (version || Date.now());
}

function rankingValue(model, key) {
  if (key === "coding") return model.evaluations?.Coding ?? model.evaluations?.coding ?? null;
  if (["speed","math","accessibilityScore"].includes(key) && !model[key]) return null;
  return model[key];
}

function sortModels(models) {
  const col = SORTABLE[state.sortKey];
  if (!col) return models;
  return [...models].sort((a, b) => {
    if (col.type === "string") {
      const va = String(a[col.key] ?? "").toLowerCase();
      const vb = String(b[col.key] ?? "").toLowerCase();
      return state.sortDir === "asc" ? va.localeCompare(vb) : vb.localeCompare(va);
    }
    const ar = rankingValue(a, col.key);
    const br = rankingValue(b, col.key);
    const av = Number(ar);
    const bv = Number(br);
    const aMissing = ar == null || ar === "" || !Number.isFinite(av);
    const bMissing = br == null || br === "" || !Number.isFinite(bv);
    if (aMissing || bMissing) {
      if (aMissing && bMissing) return 0;
      return aMissing ? 1 : -1;
    }
    const va = av;
    const vb = bv;
    return state.sortDir === "asc" ? va - vb : vb - va;
  });
}

function updateSortHeaders() {
  document.querySelectorAll("#rankings-table th.sortable").forEach((th) => {
    const key = th.dataset.sort;
    const col = SORTABLE[key];
    const arrow = state.sortKey === key ? (state.sortDir === "asc" ? " ▲" : " ▼") : "";
    th.setAttribute("aria-sort", state.sortKey === key ? (state.sortDir === "asc" ? "ascending" : "descending") : "none");
    th.textContent = (col?.label ?? key) + arrow;
    if (th.closest("table").dataset.source === "live" && ["intelligence","coding"].includes(key)) {
      const short = key === "intelligence" ? "Overall" : "Code";
      const full = document.createElement("span");
      full.className = "wide-metric";
      full.textContent = col.label;
      const narrow = document.createElement("span");
      narrow.className = "short-metric";
      narrow.textContent = short;
      th.replaceChildren(full, narrow, arrow);
    }
    th.classList.toggle("sort-active", state.sortKey === key);
    th.classList.toggle("sort-asc", state.sortKey === key && state.sortDir === "asc");
    th.classList.toggle("sort-desc", state.sortKey === key && state.sortDir === "desc");
  });
}

function onSortHeaderClick(key) {
  if (!SORTABLE[key]) return;
  if (state.sortKey === key) {
    state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
  } else {
    state.sortKey = key;
    state.sortDir = SORTABLE[key].defaultDir;
  }
  state.pages.rankings = 1;
  renderRankings();
}

function connectWs() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onopen = () => {
    const el = document.getElementById("connection-status");
    el.classList.remove("status-warning");
    el.innerHTML = "<i></i> Local service connected";
  };
  ws.addEventListener("message", (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === "theme") reloadThemeCss(msg.payload && msg.payload.version);
    } catch {
      /* not our message */
    }
  });

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === "rankings") {
      state.rankings = msg.payload;
      setPublicBoards(state.publicBoards);
      renderRankings();
    }
    if (msg.type === "public_benchmarks") {
      setPublicBoards(msg.payload?.boards);
      renderRankings();
    }
    if (msg.type === "news") {
      void Promise.allSettled([loadNews(),loadLibrary()]);
    }
    if (msg.type === "ai_picks") {
      const period = state.aiPickPeriod;
      state.aiPicks = msg.payload?.[period] ?? [];
      renderAiPicks();
    }
    if (msg.type === "videos") {
      void loadLibrary();
      const payload = msg.payload;
      state.videos = payload?.items ?? [];
      state.videosUpdatedAt = payload?.updatedAt ?? null;
      state.companyVideos = payload?.companyItems ?? [];
      state.companyVideosUpdatedAt = payload?.updatedAt ?? null;
      renderCreators();
      renderCompanyVideos();
    }
    if (msg.type === "briefing") {
      state.briefing = msg.payload;
      renderBriefing();
    }
    if (msg.type === "stack") {
      state.stack = msg.payload;
      renderStackChip();
      renderRankings();
      updateSuggestionUI();
      renderRoleGapBanner();
    }
  };

  ws.onclose = () => {
    const el = document.getElementById("connection-status");
    el.classList.add("status-warning");
    el.innerHTML = "<i></i> Cached data";
    setTimeout(connectWs, 3000);
  };
}

async function fetchJson(path, opts = {}) {
  if (mobile) return mobile.request(path, opts);
  const { timeoutMs = 30_000, ...fetchOpts } = opts;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API}${path}`, { ...fetchOpts, signal: controller.signal });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  } finally {
    clearTimeout(timer);
  }
}

function timeAgo(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diff)) return "unknown date";
  const mins = Math.max(0, Math.floor(diff / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function cleanHeadline(text) {
  return String(text).replace(/\((\d+\.\d{2,})\)/g, (_, n) => `(${Number(n).toFixed(1)})`);
}

function resolveSlug(slug) {
  return state.rankings?.variantAliases?.[slug] ?? slug;
}

function variantHoverTitle(model) {
  const variants = model?.variants ?? [];
  const exact = model?.name ? `Exact benchmark configuration: ${model.name}` : "Exact benchmark configuration";
  return variants.length ? `${exact} · ${variants.length} related variant${variants.length === 1 ? "" : "s"}: ${variants.map((v) => v.name).join(", ")}` : exact;
}

function renderStackSummary() {
  const entries = (state.stack?.entries ?? []).filter((e) => e.modelSlug);
  if (!entries.length) {
    return `<div class="stack-summary empty">
      <p class="muted">No models in My Stack yet.</p>
      <button type="button" class="btn btn-ghost btn-sm" id="open-stack-from-briefing">Set up My Stack</button>
    </div>`;
  }
  return `<div class="stack-summary">
    ${entries.map((e) => {
      const areas = normalizeAreas(e).map((a) => AREA_LABELS[a] || a).join(", ");
      const providers = normalizeProviders(e).join(", ");
      const model = state.rankings?.models?.find((m) => m.slug === resolveSlug(e.modelSlug));
      const intel = model ? fmtMetric(model.intelligence, 1) : "—";
      const price = model ? fmtPrice(model.priceBlended) : "—";
      return `<div class="stack-row">
        <div class="stack-row-role">${escapeHtml(ROLE_LABELS[e.role] || e.role)}</div>
        <div class="stack-row-body">
          <strong>${escapeHtml(e.modelName)}</strong>
          <span class="stack-row-meta">${escapeHtml(areas)} · ${escapeHtml(providers)}</span>
        </div>
        <div class="stack-row-stats">
          <span title="Overall score">${intel}</span>
          <span title="Price / 1M">${price}</span>
        </div>
      </div>`;
    }).join("")}
  </div>`;
}

function renderRoleGapBanner() {
  const banner = document.getElementById("role-gap-banner");
  if (!banner) return;
  const gaps = state.stack?.roleGaps ?? [];
  if (!gaps.length) {
    banner.classList.add("hidden");
    banner.innerHTML = "";
    return;
  }
  banner.classList.remove("hidden");
  const labels = gaps.map((g) => ROLE_LABELS[g.role] || g.role).join(", ");
  banner.innerHTML = `<div class="gap-card gap-summary">
    <div class="gap-card-main">
      <div class="gap-label">My Stack needs attention</div>
      <div class="gap-pick">${gaps.length} role${gaps.length === 1 ? "" : "s"} to review: <strong>${escapeHtml(labels)}</strong></div>
      <p class="gap-setup">Open My Stack to review the local model suggestions and choose what to add.</p>
    </div>
    <div class="gap-actions"><button type="button" class="btn btn-accent" id="open-stack-gaps">Open My Stack</button></div>
  </div>`;
  banner.querySelector("#open-stack-gaps")?.addEventListener("click", openDrawer);

  banner.querySelectorAll("[data-gap-add]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.stack = await fetchJson(`/api/stack/role-gaps/${btn.getAttribute("data-gap-add")}/add`, { method: "POST" });
      renderStackChip();
      updateSuggestionUI();
      renderRoleGapBanner();
      renderBriefing();
      renderRankings();
    });
  });
  banner.querySelectorAll("[data-gap-dismiss]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.stack = await fetchJson(`/api/stack/role-gaps/${btn.getAttribute("data-gap-dismiss")}/dismiss`, { method: "POST" });
      updateSuggestionUI();
      renderRoleGapBanner();
      renderStackChip();
    });
  });
}

function renderBriefing() {
  const el = document.getElementById("briefing");
  const b = state.briefing;
  if (!b) {
    el.innerHTML = `<p class="muted">No briefing yet. Refresh news or benchmarks, then refresh the briefing.</p>`;
    renderRoleGapBanner();
    return;
  }

  const sourceLabel = b.analystSource === "local" ? "Local AI" : b.analystSource === "rules" ? "Rule-based" : "Cached briefing";
  const gaps = state.stack?.roleGaps ?? [];
  // Live role-gap banner owns missing-role suggestions; hide stale briefing upgrade if it's a gap.
  const showUpgrade =
    b.upgradeSuggestion &&
    !gaps.some((g) => b.upgradeSlug === g.modelSlug || /missing a/i.test(b.upgradeSuggestion));
  const upgradeHtml = showUpgrade
    ? `<div class="upgrade-callout">
        <span>${escapeHtml(b.upgradeSuggestion)}</span>
        <div>
          <button class="btn btn-accent" id="briefing-apply">Switch to this model</button>
          <button class="btn btn-ghost" id="briefing-dismiss">Dismiss</button>
        </div>
      </div>`
    : "";

  el.innerHTML = `
    <div class="briefing-headline">${escapeHtml(cleanHeadline(b.headline))}</div>
    <div class="briefing-meta">
      <span>${timeAgo(b.createdAt)}</span>
      <span class="briefing-source">${sourceLabel}</span>
    </div>
    <div class="briefing-sections">
      ${section("Breaking", b.breaking)}
      ${section("Watch list", b.watchList)}
      ${section("New models", b.newModels)}
      <details open>
        <summary>Your stack</summary>
        ${renderStackSummary()}
      </details>
    </div>
    ${upgradeHtml}
  `;

  document.getElementById("open-stack-from-briefing")?.addEventListener("click", openDrawer);
  document.getElementById("briefing-apply")?.addEventListener("click", async () => {
    await fetchJson("/api/stack/apply-suggestion", { method: "POST" });
    if (state.briefing) {
      state.briefing = { ...state.briefing, upgradeSuggestion: null, upgradeSlug: null };
    }
    await loadStack();
    renderBriefing();
    renderRankings();
  });
  document.getElementById("briefing-dismiss")?.addEventListener("click", async () => {
    await fetchJson("/api/briefing/dismiss-upgrade", { method: "POST" });
    if (state.briefing) {
      state.briefing = { ...state.briefing, upgradeSuggestion: null, upgradeSlug: null };
    }
    await loadStack();
    renderBriefing();
  });

  renderRoleGapBanner();
}

function section(title, items) {
  if (!items?.length) return "";
  return `<details><summary>${title}</summary><ul>${items.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul></details>`;
}

function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function stripHtml(text) {
  return String(text)
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function fmtMetric(value, decimals = 0) {
  if (value == null || !Number.isFinite(Number(value)) || Number(value) < 0) return "—";
  return decimals ? Number(value).toFixed(decimals) : Math.round(value);
}

function fmtPrice(value) {
  if (value == null || !Number.isFinite(Number(value)) || Number(value) < 0) return "—";
  const amount = Number(value);
  if (amount > 0 && amount < 0.000001) return "<$0.000001";
  if (amount === 0) return "$0.00";
  let text = amount.toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
  if (!text.includes(".")) text += ".00";
  else while (text.split(".")[1].length < 2) text += "0";
  return `$${text}`;
}

function priceCell(model) {
  const input = fmtPrice(model.priceInput);
  const output = fmtPrice(model.priceOutput);
  const blended = fmtPrice(model.priceBlended);
  if (input === "—" && output === "—" && blended === "—") return `<span title="Pricing not published">—</span>`;
  return `<span title="Blended price uses the Artificial Analysis 3:1 input/output mix. Source: ${escapeHtml(model.fetchedAt || "leaderboard")}">${input} / ${output}<small class="price-blended"> · ${blended} blend</small></span>`;
}

function renderNews() {
  const feed = document.getElementById("news-feed");
  const updated = document.getElementById("news-updated");
  if (updated) {
    updated.textContent = state.newsUpdatedAt ? `Updated ${timeAgo(state.newsUpdatedAt)}` : "";
  }
  const items = (state.news ?? []).filter(n => safeLink(n.link));

  if (!items.length) {
    document.getElementById("news-pager").innerHTML = "";
    feed.innerHTML = `<p class="muted">No news for this filter. Try Refresh news or a wider time range.</p>`;
    return;
  }
  const visible = state.view === "overview" ? items.slice(0, 3) : pageItems(items, "news");
  feed.innerHTML = visible.map((n) => `
    <article class="news-card">
      <div class="news-meta">
        <span class="source-tier tier-${Number(n.tier) || 3}">${escapeHtml(n.source)}</span>
        <span>${escapeHtml(publicDate(n.publishedAt))} · ${timeAgo(n.publishedAt)}</span>
        <span class="news-score"><svg class="icon-star" width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l3 7h7l-5.5 4.5L18 22l-6-4-6 4 1.5-8.5L2 9h7z"/></svg> ${Number(n.relevanceScore) || 0}</span>
      </div>
      <h3><a href="${escapeHtml(safeLink(n.link))}" target="_blank" rel="noopener noreferrer">${escapeHtml(stripHtml(n.title))}</a></h3>
      ${n.summary && !stripHtml(n.summary).startsWith(stripHtml(n.title)) ? `<p class="muted news-summary">${escapeHtml(stripHtml(n.summary).slice(0, 160))}${n.summary.length > 160 ? "…" : ""}</p>` : ""}
    </article>
  `).join("");
  const pager = document.getElementById("news-pager");
  if (state.view === "overview") pager.innerHTML = `<button type="button" class="btn btn-ghost btn-sm" data-open-view="news">View all news →</button>`;
  else renderPager("news-pager", "news", items.length);
  pager.querySelector("[data-open-view]")?.addEventListener("click", () => setView("news"));
}

function renderAiPicks() {
  const feed = document.getElementById("aipick-feed");
  if (!feed) return;
  const items = (state.aiPicks ?? []).filter(n => safeLink(n.link));
  if (!items.length) {
    document.getElementById("aipick-pager").innerHTML = "";
    feed.innerHTML = `<p class="muted">No groundbreaking picks for this period yet.</p>`;
    return;
  }
  const visible = state.view === "overview" ? items.slice(0, 3) : pageItems(items, "aipicks");
  feed.innerHTML = visible.map((n) => `
    <article class="news-card aipick-card">
      <div class="news-meta">
        <span class="aipick-badge">${n.aiPickReason === "Selected by the local model" ? "Local AI" : "Rules"}</span>
        <span>${escapeHtml(n.source)}</span>
        <span>${escapeHtml(publicDate(n.publishedAt))} · ${timeAgo(n.publishedAt)}</span>
      </div>
      <h3><a href="${escapeHtml(safeLink(n.link))}" target="_blank" rel="noopener noreferrer">${escapeHtml(stripHtml(n.title))}</a></h3>
      ${n.aiPickReason ? `<p class="aipick-reason">${escapeHtml(n.aiPickReason)}</p>` : ""}
    </article>
  `).join("");
  const pager = document.getElementById("aipick-pager");
  if (state.view === "overview") pager.innerHTML = `<button type="button" class="btn btn-ghost btn-sm" data-open-view="news">View all picks →</button>`;
  else renderPager("aipick-pager", "aipicks", items.length);
  pager.querySelector("[data-open-view]")?.addEventListener("click", () => setView("news"));
}

function renderMedia(kind) {
  const creator = kind === "creator";
  const key = creator ? "creators" : "companies";
  const updated = creator ? state.videosUpdatedAt : state.companyVideosUpdatedAt;
  const results = sourceManager.media(kind, creator ? state.videos : state.companyVideos,
    document.getElementById("creator-network").value, document.getElementById("creator-search").value.trim().toLocaleLowerCase());
  const feed = document.getElementById(key + "-feed");
  const date = document.getElementById(creator ? "videos-updated" : "companies-videos-updated");
  date.textContent = updated ? "Last checked " + publicDate(updated) : "";
  if (state.videoKind === kind) document.getElementById("creator-health").textContent = results.note;
  feed.replaceChildren(...pageItems(results.entries, key).map(results.render));
  if (!results.entries.length) feed.textContent = "No recent items. Follow a source or refresh to check again.";
  renderPager(key + "-pager", key, results.entries.length);
}
for (const id of ["creator-network","creator-search"]) {
  document.getElementById(id).addEventListener("input", () => {
    state.pages.creators = state.pages.companies = 1;
    renderMedia(state.videoKind);
  });
}
function renderCreators() { renderMedia("creator"); }
function renderCompanyVideos() { renderMedia("company"); }

function updateSourceControls() {
  const data = sourceManager.data;
  if (!data) return;
  const selected = sourcePicker.value;
  const feeds = data.feeds.filter(feed => !data.mutedFeeds.includes(feed.source));
  const languages = [...new Set(feeds.map(f => f.language).filter(Boolean))];
  sourcePicker.replaceChildren(new Option("All sources", ""),
    ...languages.map(code => new Option(code === "pt-BR" ? "Português · Brasil" : code, "language:"+code)),
    ...feeds.map(f => new Option(f.source,f.source)));
  if ([...sourcePicker.options].some(option => option.value === selected)) sourcePicker.value = selected;
  const checks = data.health.filter(h => !data.mutedFeeds.includes(h.source));
  const failed = checks.filter(h => h.error);
  document.getElementById("news-health").textContent = !feeds.length ? "All feeds are muted. Enable feeds under Sources." :
    failed.length ? failed.length + " of " + checks.length + " feeds unavailable. Cached stories kept. See Sources for details." :
    !data.automatic ? "Manual refresh only" : "";
}
async function loadLibrary() {
  await sourceManager.load();
  updateSourceControls();
  renderCreators();
  renderCompanyVideos();
  renderRankings();
}
let newsSequence = 0;
async function loadNews(period = state.newsPeriod, category = state.newsCategory) {
  const params = new URLSearchParams({
    limit: "500",
    q: newsSearch.value.trim(),
    source: sourcePicker.value,
    period: period || "all",
    category: category || "all",
  });
  const sequence = ++newsSequence;
  state.newsPeriod = period;
  state.newsCategory = category;
  const data = await fetchJson(`/api/news?${params}`);
  if (sequence !== newsSequence) return;
  state.news = data.items ?? [];
  state.newsUpdatedAt = data.updatedAt ?? state.newsUpdatedAt;
  state.newsPeriod = period || "all";
  state.newsCategory = category || "all";
  renderNews();
}

async function loadAiPicks(period = state.aiPickPeriod) {
  const data = await fetchJson(`/api/news?view=ai_pick&period=${period}&limit=20`);
  state.aiPicks = data.items ?? [];
  state.aiPickPeriod = period;
  renderAiPicks();
}

async function loadVideos() {
  const data = await fetchJson("/api/videos?limit=40");
  state.videos = data.items ?? [];
  state.videosUpdatedAt = data.updatedAt ?? null;
  renderCreators();
}

async function loadCompanyVideos() {
  const data = await fetchJson("/api/videos?kind=company&limit=40");
  state.companyVideos = data.items ?? [];
  state.companyVideosUpdatedAt = data.updatedAt ?? null;
  renderCompanyVideos();
}

function setVideoKind(kind) {
  state.videoKind = kind === "company" ? "company" : "creator";
  document.querySelectorAll("[data-video-kind]").forEach((button) => {
    const selected = button.dataset.videoKind === state.videoKind;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  document.querySelector(".creators-panel")?.classList.toggle("hidden", state.videoKind !== "creator");
  document.querySelector(".companies-panel")?.classList.toggle("hidden", state.videoKind !== "company");
  document.querySelector(".companies-panel")?.classList.toggle("show-company", state.videoKind === "company");
  renderMedia(state.videoKind);
}

function winnerBadges(slug, winners) {
  if (!winners) return "";
  const badges = [];
  if (winners.overall === slug) badges.push('<span class="badge">#1 Overall</span>');
  if (winners.coding === slug) badges.push('<span class="badge">Code</span>');
  if (winners.math === slug) badges.push('<span class="badge">Math</span>');
  if (winners.price === slug) badges.push('<span class="badge">Price</span>');
  if (winners.speed === slug) badges.push('<span class="badge">Speed</span>');
  if (winners.accessibility === slug) badges.push('<span class="badge">Access</span>');
  return badges.join("");
}

function benchmarkRows(snapshot) {
  if (state.benchmarkView === "best") return Array.isArray(snapshot.models) ? snapshot.models : [];
  return Array.isArray(snapshot.testedModels) ? snapshot.testedModels : (Array.isArray(snapshot.models) ? snapshot.models : []);
}

function renderRankings() {
  const r = state.rankings;
  const tbody = document.querySelector("#rankings-table tbody");
  const updated = document.getElementById("rankings-updated");
  const publicView = document.getElementById("public-benchmark-view");
  const table = document.getElementById("rankings-table");
  const first = r?.testedModels?.[0];
  const live = !first || liveModel(first);
  labPicker.parentElement.hidden = state.benchmarkSource === "swe-bench-verified";
  document.getElementById("live-attribution").classList.toggle("hidden", !live || state.benchmarkSource !== "ranked");
  table.dataset.source = live ? "live" : "aa";
  if (live && !["intelligence","coding","name","creator"].includes(state.sortKey)) {
    state.sortKey = "intelligence";
    state.sortDir = "desc";
  }
  SORTABLE.intelligence.label = live ? "LiveBench / 100" : "AA Intelligence Index";
  SORTABLE.coding.label = live ? "Coding / 100" : "AA Coding Index";
  updateSortHeaders();
  suitePicker.parentElement.hidden = true;
  if (state.benchmarkSource !== "ranked") {
    table.classList.add("hidden");
    document.getElementById("aa-attribution")?.classList.add("hidden");
    document.querySelectorAll(".benchmark-tools .segmented").forEach((el) => el.classList.add("hidden"));
    renderPublicBenchmark();
    return;
  }
  table.classList.remove("hidden");
  document.getElementById("aa-attribution").classList.toggle("hidden", live);
  document.querySelectorAll(".benchmark-tools .segmented").forEach((el) => el.classList.toggle("hidden", live));
  if (publicView) { publicView.classList.add("hidden"); publicView.innerHTML = ""; }
  const rows = r ? (live ? r.testedModels ?? [] : benchmarkRows(r)) : [];
  if (!rows.length) {
    updated.textContent = r?.health?.warning || "Waiting for the first complete snapshot.";
    updated.classList.toggle("stale-warning", Boolean(r?.health?.stale));
    document.getElementById("rankings-pager").innerHTML = "";
    tbody.innerHTML = `<tr><td colspan="10" class="muted">No verified results yet. Refresh benchmarks to try again.</td></tr>`;
    return;
  }

  updated.textContent = [r.health?.stale && r.health.warning ? "⚠ " + r.health.warning : "",
    rows[0]?.indexVersion, "Fetched " + publicDate(r.updatedAt)].filter(Boolean).join(" · ");
  updated.classList.toggle("stale-warning", Boolean(r.health?.stale));
  const mine = resolveSlug(state.stack?.primaryModelSlug);
  const query = state.benchmarkQuery.trim().toLowerCase();
  const filtered = rows.filter((m) => {
    const matchesQuery = !query || `${m.name} ${m.displayName || ""} ${m.creator}`.toLowerCase().includes(query);
    const matchesAccess = live || state.benchmarkAccess !== "open" || /open weights|open source/i.test(String(m.accessibility || ""));
    return matchesQuery && matchesAccess && matchesLab(m, labPicker.value, sourceManager.data?.labs ?? []);
  });
  const sorted = sortModels(filtered);
  const byScore = ["intelligence","coding"].includes(state.sortKey);
  const metric = m => rankingValue(m,state.sortKey);
  const ranks = new Map();
  if (byScore) sorted.forEach((m,i) => {
    const key = metric(m)?.toFixed(2);
    if (key && !ranks.has(key)) ranks.set(key,i+1);
  });

  state.pages.rankings = Math.min(state.pages.rankings, Math.max(1, Math.ceil(sorted.length / PAGE_SIZE.rankings)));
  const pageStart = (state.pages.rankings - 1) * PAGE_SIZE.rankings;
  tbody.innerHTML = sorted.slice(pageStart, pageStart + PAGE_SIZE.rankings).map((m, i) => {
    const position = byScore ? ranks.get(metric(m)?.toFixed(2)) ?? "—" : pageStart + i + 1;
    const cls = [
      byScore && state.sortDir === "desc" && position === 1 ? "row-gold" : "",
      m.slug === mine ? "row-mine" : "",
    ].filter(Boolean).join(" ");
    const shownName = m.name ?? m.displayName;
    const hover = variantHoverTitle(m);
    const winners = state.benchmarkView === "best" ? r.winners : (r.testedWinners ?? r.winners);
    const badges = winnerBadges(m.slug, winners);
    const bestBadge = state.benchmarkView === "best" && badges ? '<span class="badge">Best reported</span>' : "";
    return `<tr class="${cls}">
      <td>${position}</td>
      <td class="${state.sortKey === "name" ? "col-sort-active" : ""}" ${hover ? `title="${escapeHtml(hover)}"` : ""}>${safeLink(m.url) ? `<a href="${escapeHtml(safeLink(m.url))}" target="_blank" rel="noopener noreferrer">${escapeHtml(shownName)}</a>` : escapeHtml(shownName)}<small class="short-metric">${escapeHtml(m.creator)}</small></td>
      <td class="${state.sortKey === "creator" ? "col-sort-active" : ""}">${escapeHtml(m.creator)}</td>
      <td class="${state.sortKey === "intelligence" ? "col-sort-active" : ""}">${fmtMetric(m.intelligence, 2)}</td>
      <td class="${state.sortKey === "coding" ? "col-sort-active" : ""}">${fmtMetric(rankingValue(m, "coding"), 2)}</td>
      <td class="${state.sortKey === "math" ? "col-sort-active" : ""}">${fmtMetric(m.math, 1)}</td>
      <td class="${state.sortKey === "priceBlended" ? "col-sort-active" : ""}">${priceCell(m)}</td>
      <td class="${state.sortKey === "speed" ? "col-sort-active" : ""}">${fmtMetric(m.speed || null)}</td>
      <td class="${state.sortKey === "accessibilityScore" ? "col-sort-active" : ""}"><span>${escapeHtml(m.accessibility || "Unknown")}</span>${m.licenseUrl && safeLink(m.licenseUrl) ? ` · <a href="${escapeHtml(safeLink(m.licenseUrl))}" target="_blank" rel="noopener noreferrer">license</a>` : ""}${m.weightsUrl && safeLink(m.weightsUrl) ? ` · <a href="${escapeHtml(safeLink(m.weightsUrl))}" target="_blank" rel="noopener noreferrer">weights</a>` : ""}</td>
      <td>${badges}${bestBadge}</td>
    </tr>`;
  }).join("");
  if (!sorted.length) tbody.innerHTML = '<tr><td colspan="10">No models match these filters.</td></tr>';
  for (const key of ["coding","math","priceBlended","speed","accessibilityScore"]) {
    const header = table.querySelector(`th[data-sort="${key}"]`);
    const hidden = !rows.some(row => key === "coding"
      ? Number.isFinite(row.evaluations?.Coding ?? row.evaluations?.coding)
      : key === "priceBlended" ? row.priceInput != null || row.priceOutput != null : row[key] > 0);
    for (const row of table.rows) if (row.cells[header.cellIndex]) row.cells[header.cellIndex].hidden = hidden;
  }
  renderPager("rankings-pager", "rankings", sorted.length);
}

function publicValue(value) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  const number = Number(value);
  return Number.isInteger(number) ? String(number) : number.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

function publicDate(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function publicCalendarDate(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

function setPublicBoards(boards) {
  state.publicBoards = Array.isArray(boards) ? boards : [];
  const select = document.getElementById("benchmark-source");
  if (!select) return;
  const selected = state.benchmarkSource;
  select.replaceChildren(...boardOptions(state.publicBoards, state.rankings));
  select.value = [...select.options].some((option) => option.value === selected) ? selected : "ranked";
  state.benchmarkSource = select.value;
}

function renderPublicBenchmark() {
  const view = document.getElementById("public-benchmark-view");
  const pager = document.getElementById("rankings-pager");
  if (!view) return;
  const quick = state.benchmarkSource.startsWith("livebench:") ? state.benchmarkSource.slice(10) : null;
  const sourceId = quick ? "livebench" : state.benchmarkSource;
  const labs = sourceManager.data?.labs ?? [];
  const board = capabilityBoard(sourceId, state.rankings, labPicker.value, labs) ??
    selectSuite(state.publicBoards.find(candidate => candidate.id === sourceId), suitePicker, labPicker.value, labs, quick);
  if (!board) {
    const updated = document.getElementById("rankings-updated");
    if (updated) { updated.textContent = ""; updated.classList.remove("stale-warning"); }
    view.classList.remove("hidden");
    view.innerHTML = '<p class="muted">Source unavailable. Refresh to try again.</p>';
    pager.innerHTML = "";
    return;
  }
  const columns = Array.isArray(board.columns) ? board.columns : [];
  const query = state.benchmarkQuery.trim().toLowerCase();
  const rows = (Array.isArray(board.rows) ? board.rows : []).filter((row) => !query || [row.name, row.detail, row.status, row.warning].filter(Boolean).join(" ").toLowerCase().includes(query));
  const publicPageSize = 5;
  state.pages.rankings = Math.min(state.pages.rankings, Math.max(1, Math.ceil(rows.length / publicPageSize)));
  const pageStart = (state.pages.rankings - 1) * publicPageSize;
  const visible = rows.slice(pageStart, pageStart + publicPageSize);
  const sourceCalendarDate = publicCalendarDate(board.sourceUpdatedAt);
  const sourceDate = sourceCalendarDate ? `${board.sourceUpdatedLabel || "Source updated"} · ${sourceCalendarDate}` : (board.sourceVersion ? "" : "Source update date unavailable");
  const fetchedDate = board.fetchedAt && publicDate(board.fetchedAt) ? `Fetched ${publicDate(board.fetchedAt)}` : "Fetch date unavailable";
  const sourceVersion = board.sourceVersion ? `Suite release ${board.sourceVersion}` : "";
  const links = [
    board.sourceUrl ? `<a href="${escapeHtml(safeLink(board.sourceUrl))}" target="_blank" rel="noopener noreferrer">Source</a>` : "",
    board.methodologyUrl ? `<a href="${escapeHtml(safeLink(board.methodologyUrl))}" target="_blank" rel="noopener noreferrer">Methodology</a>` : "",
  ].filter(Boolean).join(" · ");
  const notice = board.error || board.stale ? `<p class="benchmark-source-error" role="status">${escapeHtml(board.error || "This source may be stale.")}${rows.length ? " Showing the last cached dataset." : ""}</p>` : "";
  const updated = document.getElementById("rankings-updated");
  if (updated) { updated.textContent = board.stale ? "⚠ Cached source data" : ""; updated.classList.toggle("stale-warning", board.stale === true); }
  view.classList.remove("hidden");
  view.innerHTML = `${notice}<div class="public-benchmark-head"><div><h3>${escapeHtml(board.name || state.benchmarkSource)}</h3><p class="muted">${escapeHtml(board.description || "Public benchmark results")}</p></div><div class="public-benchmark-meta">${sourceVersion ? `<span>${escapeHtml(sourceVersion)}</span>` : ""}<span>${escapeHtml(sourceDate)}</span><span>${escapeHtml(fetchedDate)}</span></div></div><div class="table-wrap" tabindex="0" role="region" aria-label="Evaluation results"><table><thead><tr><th>#</th><th>${escapeHtml(board.entityLabel || "Model")}</th><th>${escapeHtml(board.metricLabel || "Score")}</th></tr></thead><tbody>${visible.length ? visible.map((row, index) => { const submitted = publicCalendarDate(row.testedAt); const detail = [row.detail, row.status, submitted ? `Submitted ${submitted}` : ""].filter(Boolean).join(" · "); const warning = row.warning ? `<small class="public-row-warning">${escapeHtml(row.warning)}</small>` : ""; const categories = columns.map((column) => `<div><span>${escapeHtml(column.label || column.key)}</span><strong>${publicValue(row.values?.[column.key])}</strong></div>`).join(""); const categoryDetails = columns.length ? `<details class="public-category-details"><summary>Category scores</summary><div class="public-category-grid">${categories}</div></details>` : ""; return `<tr><td>${pageStart + index + 1}</td><td>${row.url && safeLink(row.url) ? `<a href="${escapeHtml(safeLink(row.url))}" target="_blank" rel="noopener noreferrer">${escapeHtml(row.name || row.id)}</a>` : escapeHtml(row.name || row.id)}${detail ? `<small class="public-row-detail">${escapeHtml(detail)}</small>` : ""}${warning}</td><td><strong>${publicValue(row.score)}</strong>${categoryDetails}</td></tr>`; }).join("") : `<tr><td colspan="3" class="muted">No rows match this filter.</td></tr>`}</tbody></table></div><p class="attribution">${links}${links ? " · " : ""}${escapeHtml(board.metricLabel || "Metric")} values are reported by this source and are not combined with other boards.</p>`;
  renderPager("rankings-pager", "rankings", rows.length, publicPageSize);
}

async function loadPublicBenchmarks() {
  try {
    const payload = await fetchJson("/api/benchmarks");
    setPublicBoards(payload?.boards);
  } catch (error) {
    setPublicBoards(state.publicBoards);
    console.warn("Public benchmark sources unavailable", error);
  }
  renderRankings();
}

function renderStackChip() {
  const chip = document.getElementById("stack-chip");
  const badge = document.getElementById("upgrade-badge");
  const s = state.stack;
  const entries = s?.entries?.filter((e) => e.modelSlug) ?? [];
  if (!entries.length) {
    chip.textContent = "Set your models in My Stack →";
    chip.style.cursor = "pointer";
    chip.onclick = openDrawer;
    badge.classList.add("hidden");
    return;
  }
  const primary = entries.find((e) => e.role === "primary") ?? entries[0];
  const extra = entries.length > 1 ? ` +${entries.length - 1}` : "";
  chip.textContent = `${primary.modelName} · ${(normalizeProviders(primary)).join(", ")}${extra}`;
  chip.title = entries.map((e) => {
    const areas = normalizeAreas(e).join("+");
    const providers = normalizeProviders(e).join(", ");
    return `${ROLE_LABELS[e.role] || e.role} (${areas}) @ ${providers}: ${e.modelName}`;
  }).join("\n");
  chip.onclick = openDrawer;
  chip.style.cursor = "pointer";

  const hasSuggestion =
    entries.some((e) => e.suggestedUpgradeSlug && !e.suggestedUpgradeDismissed) ||
    (s?.roleGaps?.length ?? 0) > 0;
  badge.classList.toggle("hidden", !hasSuggestion);
  badge.textContent = (s?.roleGaps?.length ?? 0) > 0 ? "Missing role" : "Better match available";
  badge.onclick = openDrawer;
}

const ROLE_LABELS = {
  primary: "Primary hard tasks",
  secondary: "Secondary budget hard tasks",
  free: "Free option",
};

const AREA_LABELS = {
  coding: "Coding",
  writing: "Writing",
  reasoning: "Reasoning",
  general: "General",
};

const PROVIDERS = [
  "Cursor",
  "Claude Code",
  "Web",
  "Anthropic API",
  "OpenAI API",
  "OpenRouter",
  "Ollama",
  "Other",
];

let modelOptions = [];

function newLocalEntryId() {
  return `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function emptyEntry() {
  return {
    id: newLocalEntryId(),
    modelSlug: "",
    modelName: "",
    role: "primary",
    areas: ["coding"],
    providers: ["Cursor"],
    suggestedUpgradeSlug: null,
    suggestedUpgradeDismissed: false,
  };
}

function modelSelectHtml(selectedSlug, selectedName) {
  const unavailable = selectedSlug && !modelOptions.some(m => m.slug === selectedSlug)
    ? `<option value="${escapeHtml(selectedSlug)}" selected>${escapeHtml(selectedName || selectedSlug)} · outside current results</option>` : "";
  return `<option value="">— Select model —</option>` + unavailable +
    modelOptions.map((m) =>
      `<option value="${escapeHtml(m.slug)}" ${m.slug === selectedSlug ? "selected" : ""}>${escapeHtml(m.name)} (${escapeHtml(m.creator)})</option>`
    ).join("");
}

function roleSelectHtml(selected) {
  return Object.entries(ROLE_LABELS).map(([value, label]) =>
    `<option value="${value}" ${value === selected ? "selected" : ""}>${label}</option>`
  ).join("");
}

function checkboxGroupHtml(name, options, selected) {
  const selectedSet = new Set(selected || []);
  return Object.entries(options).map(([value, label]) =>
    `<label class="chip-check"><input type="checkbox" data-group="${name}" value="${escapeHtml(value)}" ${selectedSet.has(value) ? "checked" : ""} /> ${escapeHtml(label)}</label>`
  ).join("");
}

function providerCheckboxHtml(selected) {
  const selectedSet = new Set(selected || []);
  return PROVIDERS.map((p) =>
    `<label class="chip-check"><input type="checkbox" data-group="providers" value="${escapeHtml(p)}" ${selectedSet.has(p) ? "checked" : ""} /> ${escapeHtml(p)}</label>`
  ).join("");
}

function normalizeAreas(entry) {
  if (Array.isArray(entry.areas) && entry.areas.length) return entry.areas;
  if (entry.area) return [entry.area];
  return ["coding"];
}

function normalizeProviders(entry) {
  if (Array.isArray(entry.providers) && entry.providers.length) return entry.providers;
  if (entry.provider) return [entry.provider];
  return ["Cursor"];
}

function renderStackEntries() {
  const container = document.getElementById("stack-entries");
  const entries = state.stack?.entries?.length ? state.stack.entries : [emptyEntry()];
  if (!state.stack) state.stack = { entries };
  if (!state.stack.entries?.length) state.stack.entries = entries;

  container.innerHTML = state.stack.entries.map((e) => {
    const areas = normalizeAreas(e);
    const providers = normalizeProviders(e);
    const suggested = e.suggestedUpgradeSlug && !e.suggestedUpgradeDismissed
      ? state.rankings?.models?.find((m) => m.slug === resolveSlug(e.suggestedUpgradeSlug))
      : null;
    const suggestHtml = suggested
      ? `<div class="entry-suggestion">
          Better: <strong>${escapeHtml(suggested.name)}</strong>
          <button type="button" class="btn btn-accent btn-sm" data-apply="${escapeHtml(e.id)}">Switch</button>
          <button type="button" class="btn btn-ghost btn-sm" data-dismiss="${escapeHtml(e.id)}">Dismiss</button>
        </div>`
      : "";

    return `<div class="stack-entry" data-id="${escapeHtml(e.id)}">
      <div class="stack-entry-grid">
        <label>Model
          <select class="entry-model">${modelSelectHtml(e.modelSlug, e.modelName)}</select>
        </label>
        <label>Role
          <select class="entry-role">${roleSelectHtml(e.role)}</select>
        </label>
        <div class="chip-field">
          <span class="chip-label">Areas</span>
          <div class="chip-row">${checkboxGroupHtml("areas", AREA_LABELS, areas)}</div>
        </div>
        <div class="chip-field">
          <span class="chip-label">Providers</span>
          <div class="chip-row">${providerCheckboxHtml(providers)}</div>
        </div>
      </div>
      ${suggestHtml}
      <button type="button" class="btn btn-ghost btn-sm entry-remove" data-remove="${escapeHtml(e.id)}">Remove</button>
    </div>`;
  }).join("");

  container.querySelectorAll("[data-remove]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-remove");
      state.stack.entries = state.stack.entries.filter((e) => e.id !== id);
      if (!state.stack.entries.length) state.stack.entries = [emptyEntry()];
      renderStackEntries();
    });
  });

  container.querySelectorAll("[data-apply]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-apply");
      state.stack = await fetchJson(`/api/stack/entries/${id}/apply-suggestion`, { method: "POST" });
      if (state.briefing) {
        state.briefing = { ...state.briefing, upgradeSuggestion: null, upgradeSlug: null };
        renderBriefing();
      }
      renderStackEntries();
      renderStackChip();
      renderRankings();
    });
  });

  container.querySelectorAll("[data-dismiss]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-dismiss");
      state.stack = await fetchJson(`/api/stack/entries/${id}/dismiss-suggestion`, { method: "POST" });
      if (state.briefing) {
        state.briefing = { ...state.briefing, upgradeSuggestion: null, upgradeSlug: null };
        renderBriefing();
      }
      renderStackEntries();
      renderStackChip();
    });
  });
}

function collectEntriesFromDom() {
  const rows = [...document.querySelectorAll("#stack-entries .stack-entry")];
  return rows.map((row) => {
    const id = row.dataset.id;
    const prev = state.stack?.entries?.find((e) => e.id === id);
    const modelSel = row.querySelector(".entry-model");
    const slug = modelSel.value;
    const name = modelOptions.find(model => model.slug === slug)?.name ?? prev?.modelName ?? "";
    const areas = [...row.querySelectorAll('input[data-group="areas"]:checked')].map((el) => el.value);
    const providers = [...row.querySelectorAll('input[data-group="providers"]:checked')].map((el) => el.value);
    return {
      id,
      modelSlug: slug,
      modelName: name,
      role: row.querySelector(".entry-role").value,
      areas: areas.length ? areas : ["coding"],
      providers: providers.length ? providers : ["Cursor"],
      suggestedUpgradeSlug: prev?.suggestedUpgradeSlug ?? null,
      suggestedUpgradeDismissed: prev?.suggestedUpgradeDismissed ?? false,
    };
  });
}

function updateSuggestionUI() {
  const box = document.getElementById("suggestion-box");
  const gapsBox = document.getElementById("role-gaps-box");
  if (!box) return;

  const preferEl = document.getElementById("prefer-cursor-ready");
  if (preferEl) preferEl.checked = state.stack?.preferCursorReady !== false;

  const gaps = state.stack?.roleGaps ?? [];
  if (gapsBox) {
    if (!gaps.length) {
      gapsBox.classList.add("hidden");
      gapsBox.innerHTML = "";
    } else {
      gapsBox.classList.remove("hidden");
      gapsBox.innerHTML = `<div class="gaps-title">Missing roles — SOTA picks</div>` + gaps.map((g) => `
        <div class="suggestion-line">
          <span>${escapeHtml(g.reason)}</span>
          <button type="button" class="btn btn-accent btn-sm" data-gap-add="${escapeHtml(g.role)}">Add to stack</button>
          <button type="button" class="btn btn-ghost btn-sm" data-gap-dismiss="${escapeHtml(g.role)}">Dismiss</button>
        </div>`).join("");
      gapsBox.querySelectorAll("[data-gap-add]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          state.stack = await fetchJson(`/api/stack/role-gaps/${btn.getAttribute("data-gap-add")}/add`, { method: "POST" });
          renderStackEntries();
          renderStackChip();
          updateSuggestionUI();
          renderRoleGapBanner();
          renderBriefing();
          renderRankings();
        });
      });
      gapsBox.querySelectorAll("[data-gap-dismiss]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          state.stack = await fetchJson(`/api/stack/role-gaps/${btn.getAttribute("data-gap-dismiss")}/dismiss`, { method: "POST" });
          updateSuggestionUI();
          renderRoleGapBanner();
          renderStackChip();
        });
      });
    }
  }

  const pending = (state.stack?.entries ?? []).filter(
    (e) => e.suggestedUpgradeSlug && !e.suggestedUpgradeDismissed,
  );
  if (!pending.length) {
    box.classList.add("hidden");
    box.innerHTML = "";
    return;
  }
  box.classList.remove("hidden");
  box.innerHTML = pending.map((e) => {
    const model = state.rankings?.models?.find((m) => m.slug === resolveSlug(e.suggestedUpgradeSlug));
    const areas = normalizeAreas(e).map((a) => AREA_LABELS[a] || a).join(", ");
    const providers = normalizeProviders(e).join(", ");
    return `<div class="suggestion-line">
      <span>${escapeHtml(ROLE_LABELS[e.role] || e.role)} (${escapeHtml(areas)}) @ ${escapeHtml(providers)}:
        consider <strong>${escapeHtml(model?.name ?? e.suggestedUpgradeSlug)}</strong></span>
      <button type="button" class="btn btn-accent btn-sm" data-box-apply="${escapeHtml(e.id)}">Switch</button>
      <button type="button" class="btn btn-ghost btn-sm" data-box-dismiss="${escapeHtml(e.id)}">Dismiss</button>
    </div>`;
  }).join("");

  box.querySelectorAll("[data-box-apply]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.stack = await fetchJson(`/api/stack/entries/${btn.getAttribute("data-box-apply")}/apply-suggestion`, { method: "POST" });
      renderStackEntries();
      renderStackChip();
      updateSuggestionUI();
      renderRankings();
    });
  });
  box.querySelectorAll("[data-box-dismiss]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.stack = await fetchJson(`/api/stack/entries/${btn.getAttribute("data-box-dismiss")}/dismiss-suggestion`, { method: "POST" });
      renderStackEntries();
      renderStackChip();
      updateSuggestionUI();
    });
  });
}

async function loadModels() {
  modelOptions = await fetchJson("/api/models");
}

async function loadStack() {
  state.stack = await fetchJson("/api/stack");
  if (!state.stack.entries) state.stack.entries = [];
  renderStackEntries();
  renderStackChip();
  updateSuggestionUI();
  renderRoleGapBanner();
}

function openDrawer() {
  const drawer = document.getElementById("stack-drawer");
  renderStackEntries();
  updateSuggestionUI();
  if (!drawer.open) drawer.showModal();
}

function closeDrawer() {
  document.getElementById("stack-drawer").close();
}

if (!mobile) {
  const settings = document.getElementById("open-native-settings");
  settings.hidden = false;
  settings.addEventListener("click", () => { window.location.href = "aipulse://settings"; });
}

document.getElementById("open-stack").addEventListener("click", openDrawer);
document.getElementById("close-stack").addEventListener("click", closeDrawer);
document.querySelector(".drawer-backdrop").addEventListener("click", closeDrawer);

document.getElementById("add-stack-entry").addEventListener("click", () => {
  if (!state.stack) state.stack = { entries: [] };
  if (!state.stack.entries) state.stack.entries = [];
  // Sync current DOM values before adding
  state.stack.entries = collectEntriesFromDom();
  state.stack.entries.push(emptyEntry());
  renderStackEntries();
});

document.getElementById("news-period-filters")?.addEventListener("click", async (e) => {
  const btn = e.target.closest(".filter");
  if (!btn) return;
  document.querySelectorAll("#news-period-filters .filter").forEach((f) => f.classList.remove("active"));
  btn.classList.add("active");
  try {
    state.pages.news = 1;
    await loadNews(btn.dataset.period, state.newsCategory);
  } catch (err) {
    console.error(err);
  }
});

document.getElementById("news-filters").addEventListener("click", async (e) => {
  const btn = e.target.closest(".filter");
  if (!btn) return;
  document.querySelectorAll("#news-filters .filter").forEach((f) => f.classList.remove("active"));
  btn.classList.add("active");
  try {
    state.pages.news = 1;
    await loadNews(state.newsPeriod, btn.dataset.cat);
  } catch (err) {
    console.error(err);
  }
});

document.getElementById("aipick-filters")?.addEventListener("click", async (e) => {
  const btn = e.target.closest(".filter");
  if (!btn) return;
  document.querySelectorAll("#aipick-filters .filter").forEach((f) => f.classList.remove("active"));
  btn.classList.add("active");
  try {
    await loadAiPicks(btn.dataset.period);
  } catch (err) {
    console.error(err);
  }
});

document.getElementById("refresh-news")?.addEventListener("click", async () => {
  const btn = document.getElementById("refresh-news");
  const prev = btn.textContent;
  btn.textContent = "Refreshing…";
  btn.disabled = true;
  try {
    await fetchJson("/api/news/refresh", { method: "POST", timeoutMs: 90_000 });
    await Promise.allSettled([
      loadLibrary(), loadNews(state.newsPeriod, state.newsCategory),
      loadAiPicks(state.aiPickPeriod),
    ]);
  } catch (err) {
    console.error(err);
    btn.textContent = "Refresh failed";
    // Still try to show whatever is cached on the server.
    await Promise.allSettled([
      loadLibrary(), loadNews(state.newsPeriod, state.newsCategory),
      loadAiPicks(state.aiPickPeriod),
    ]);
    await new Promise((r) => setTimeout(r, 1200));
  } finally {
    btn.textContent = prev;
    btn.disabled = false;
  }
});

async function refreshResource(buttonId, endpoint, loaders) {
  const btn = document.getElementById(buttonId);
  if (!btn) return;
  const previous = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Refreshing…";
  try { await fetchJson(endpoint, { method: "POST", timeoutMs: 90_000 }); }
  catch (err) { console.warn(`Refresh failed: ${endpoint}`, err); }
  await Promise.allSettled(loaders.map((loader) => loader()));
  btn.disabled = false;
  btn.textContent = previous;
}

document.getElementById("refresh-rankings")?.addEventListener("click", async () => {
  const button = document.getElementById("refresh-rankings");
  const previous = button.textContent;
  button.disabled = true;
  button.textContent = "Refreshing…";
  try {
    if (usesRanking(state.benchmarkSource)) {
      await fetchJson("/api/rankings/refresh", { method: "POST", timeoutMs: 90_000 });
      state.rankings = await fetchJson("/api/rankings");
      setPublicBoards(state.publicBoards);
    } else {
      const result = await fetchJson("/api/benchmarks/refresh", { method: "POST", timeoutMs: 90_000 });
      if (Array.isArray(result?.boards)) setPublicBoards(result.boards);
      if (mobile) state.rankings = await fetchJson("/api/rankings");
    }
    renderRankings();
  } catch (error) {
    const updated = document.getElementById("rankings-updated");
    if (updated) { updated.textContent = "⚠ Refresh failed — showing cached data"; updated.classList.add("stale-warning"); }
  } finally {
    button.disabled = false;
    button.textContent = previous;
  }
});
document.getElementById("benchmark-source")?.addEventListener("change", (event) => { state.benchmarkSource = event.target.value; state.pages.rankings = 1; renderRankings(); });
document.getElementById("refresh-videos")?.addEventListener("click", () => refreshResource("refresh-videos", "/api/videos/refresh", [loadVideos, loadCompanyVideos, loadLibrary]));
document.getElementById("benchmark-search")?.addEventListener("input", (event) => { state.benchmarkQuery = event.target.value; state.pages.rankings = 1; renderRankings(); });
document.querySelectorAll("[data-benchmark-view]").forEach((button) => button.addEventListener("click", () => { document.querySelectorAll("[data-benchmark-view]").forEach((b) => b.classList.remove("active")); button.classList.add("active"); state.benchmarkView = button.dataset.benchmarkView; state.pages.rankings = 1; renderRankings(); }));
document.querySelectorAll("[data-access-filter]").forEach((button) => button.addEventListener("click", () => { document.querySelectorAll("[data-access-filter]").forEach((b) => b.classList.remove("active")); button.classList.add("active"); state.benchmarkAccess = button.dataset.accessFilter; state.pages.rankings = 1; renderRankings(); }));
document.querySelectorAll("[data-video-kind]").forEach((button) => button.addEventListener("click", () => setVideoKind(button.dataset.videoKind)));
document.getElementById("manage-creators").addEventListener("click", () => {
  setView("sources");
  sourceManager.select("following");
  document.getElementById("profile-kind").value = state.videoKind;
  document.getElementById("profile-input").focus();
});
for (const picker of [labPicker,suitePicker]) picker.addEventListener("change", () => {
  state.pages.rankings = 1;
  renderRankings();
});
let searchTimer;
for (const control of [sourcePicker,newsSearch]) control.addEventListener("input", () => {
  state.pages.news = 1;
  clearTimeout(searchTimer);
  newsSequence++;
  searchTimer = setTimeout(() => loadNews().catch(() => {
    document.getElementById("news-health").textContent = "Search unavailable. Showing cached results.";
  }), 180);
});

document.getElementById("stack-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const entries = collectEntriesFromDom().filter((row) => row.modelSlug);
  const preferCursorReady = document.getElementById("prefer-cursor-ready")?.checked !== false;
  state.stack = await fetchJson("/api/stack", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entries, preferCursorReady }),
  });
  renderStackEntries();
  renderStackChip();
  updateSuggestionUI();
  renderRoleGapBanner();
  renderBriefing();
  renderRankings();
  closeDrawer();
});

document.getElementById("refresh-briefing").addEventListener("click", async () => {
  const btn = document.getElementById("refresh-briefing");
  btn.textContent = "Refreshing…";
  btn.disabled = true;
  try {
    state.briefing = await fetchJson("/api/briefing/refresh", { method: "POST" });
    renderBriefing();
    updateSuggestionUI();
  } finally {
    btn.textContent = "Refresh briefing";
    btn.disabled = false;
  }
});

/* —— Embedded chat —— */
const CHAT_MODEL_KEY = "ai-pulse-chat-model";
const chatState = {
  open: false,
  models: [],
  searchBackend: "none",
  searchEnabled: false,
  messages: [],
  sending: false,
};

const CHAT_SUGGESTIONS = [
  "Who leads coding right now?",
  "What’s new in AI news today?",
  "Who leads overall on LiveBench?",
  "Quem lidera em raciocínio?",
];

function escapeChatHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function searchStatusLabel() {
  if (chatState.searchEnabled && chatState.models.length) return "Local by default · optional web search";
  return chatState.models.length ? "On-device model · search off" : "Saved results only · no model required";
}

function renderChatSearchStatus() {
  const el = document.getElementById("chat-search-status");
  if (el) el.textContent = searchStatusLabel();
  const option = document.getElementById("chat-web-option");
  option.hidden = Boolean(mobile) || !chatState.searchEnabled || !chatState.models.length;
  if (option.hidden) document.getElementById("chat-web").checked = false;
}

function populateChatModels() {
  const select = document.getElementById("chat-model");
  if (!select) return;
  select.innerHTML = "";
  if (!chatState.models.length) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "Saved data · news and rankings";
    select.appendChild(opt);
    select.disabled = true;
    return;
  }
  select.disabled = false;
  const saved = localStorage.getItem(CHAT_MODEL_KEY);
  for (const m of chatState.models) {
    const opt = document.createElement("option");
    opt.value = m.id;
    opt.textContent = `${m.label} — ${m.description}`;
    select.appendChild(opt);
  }
  if (saved && chatState.models.some((m) => m.id === saved)) {
    select.value = saved;
  }
}

function renderChatMessages() {
  const root = document.getElementById("chat-messages");
  if (!root) return;

  if (!chatState.messages.length) {
    root.innerHTML = `
      <div class="chat-empty">
        <p>Look up leaders and recent headlines directly from saved data. Enable Local AI under Sources for broader questions.</p>
        <div class="chat-suggestions">
          ${CHAT_SUGGESTIONS.map(
            (s) => `<button type="button" class="chat-suggestion" data-prompt="${escapeChatHtml(s)}">${escapeChatHtml(s)}</button>`,
          ).join("")}
        </div>
      </div>`;
    root.querySelectorAll(".chat-suggestion").forEach((btn) => {
      btn.addEventListener("click", () => {
        const input = document.getElementById("chat-input");
        input.value = btn.dataset.prompt;
        input.focus();
        document.getElementById("chat-form").requestSubmit();
      });
    });
    return;
  }

  root.innerHTML = chatState.messages
    .map((m) => {
      if (m.role === "error") {
        return `<div class="chat-bubble error">${escapeChatHtml(m.content)}</div>`;
      }
      const meta =
        m.role === "assistant" && (m.searched || (m.citations && m.citations.length))
          ? `<div class="chat-meta">
              ${m.fromTable ? `<span class="chat-chip">Saved data</span>` : ""}
              ${m.searched ? `<span class="chat-chip">Searched the web</span>` : ""}
            </div>
            ${
              m.citations?.length
                ? `<div class="chat-citations">${m.citations
                    .map(
                      (c) =>
                        `<a href="${escapeChatHtml(safeLink(c.url))}" target="_blank" rel="noopener noreferrer">${escapeChatHtml(c.title || c.url)}</a>`,
                    )
                    .join("")}</div>`
                : ""
            }`
          : "";
      return `<div class="chat-bubble ${m.role}">${escapeChatHtml(m.content)}${meta}</div>`;
    })
    .join("");

  root.scrollTop = root.scrollHeight;
}

function setChatOpen(open) {
  chatState.open = open;
  if (!open) document.getElementById("chat-web").checked = false;
  document.getElementById("chat-panel")?.classList.toggle("hidden", !open);
  if (open) {
    // Opening the on-screen keyboard here hides all suggested prompts.
    const touch = mobile || matchMedia("(pointer: coarse)").matches;
    document.getElementById(touch ? "chat-close" : "chat-input")?.focus();
    renderChatMessages();
  }
}

async function loadChatModels() {
  try {
    const data = await fetchJson("/api/chat/models");
    chatState.models = data.models ?? [];
    chatState.searchBackend = data.searchBackend ?? "none";
    chatState.searchEnabled = Boolean(data.searchEnabled);
    populateChatModels();
    renderChatSearchStatus();
  } catch (err) {
    console.warn("Chat models unavailable", err);
    chatState.models = [];
    populateChatModels();
    renderChatSearchStatus();
  }
}

async function sendChatMessage(text) {
  const content = text.trim();
  if (!content || chatState.sending) return;

  const modelId = document.getElementById("chat-model")?.value;
  if (modelId) localStorage.setItem(CHAT_MODEL_KEY, modelId);
  chatState.messages.push({ role: "user", content });
  renderChatMessages();

  const input = document.getElementById("chat-input");
  const sendBtn = document.getElementById("chat-send");
  input.value = "";
  chatState.sending = true;
  sendBtn.disabled = true;
  sendBtn.textContent = "…";

  const checkbox = document.getElementById("chat-web");
  const searchWeb = !document.getElementById("chat-web-option").hidden && checkbox.checked;
  checkbox.checked = false;
  checkbox.disabled = true;
  const history = chatState.messages
    .filter((m) => m.role === "user" || m.role === "assistant")
    .slice(-9)
    .map((m, i, turns) => ({ role:m.role, content:i === turns.length-1 ? m.content : m.content.slice(0,1200) }));

  try {
    const answer = searchWeb ? null : await lookup(content, state.rankings, fetchJson);
    if (!answer && !modelId) throw new Error("Try a leader or recent news question. For other requests, choose a model under Sources → Local AI.");
    const result = answer ?? await fetchJson("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ modelId, messages: history, searchWeb }), timeoutMs: 125000,
    });
    chatState.messages.push({
      role: "assistant",
      content: result.reply ?? "",
      fromTable:Boolean(answer),
      searched: Array.isArray(result.toolsUsed) && result.toolsUsed.includes("web_search"),
      citations: result.citations ?? [],
    });
  } catch (err) {
    let msg = err.message || "Chat request failed";
    try {
      const parsed = JSON.parse(msg);
      if (parsed?.error) msg = parsed.error;
    } catch {
      /* keep raw */
    }
    chatState.messages.push({
      role: "error",
      content: msg,
    });
  } finally {
    chatState.sending = false;
    checkbox.disabled = false;
    sendBtn.disabled = false;
    sendBtn.textContent = "Send";
    renderChatMessages();
  }
}

document.getElementById("chat-fab")?.addEventListener("click", () => setChatOpen(!chatState.open));
document.getElementById("chat-close")?.addEventListener("click", () => setChatOpen(false));
document.getElementById("chat-clear")?.addEventListener("click", () => {
  chatState.messages = [];
  document.getElementById("chat-web").checked = false;
  renderChatMessages();
});
document.getElementById("chat-model")?.addEventListener("change", (e) => {
  localStorage.setItem(CHAT_MODEL_KEY, e.target.value);
});
document.getElementById("chat-form")?.addEventListener("submit", (e) => {
  e.preventDefault();
  sendChatMessage(document.getElementById("chat-input").value);
});
document.getElementById("chat-input")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    document.getElementById("chat-form").requestSubmit();
  }
});

document.querySelectorAll(".nav-item").forEach((item) => item.addEventListener("click", () => setView(item.dataset.view)));
document.getElementById("sidebar-stack")?.addEventListener("click", openDrawer);
document.getElementById("sidebar-chat")?.addEventListener("click", () => setChatOpen(true));
setView("overview");

async function init() {
  if (!mobile) connectWs();
  else {
    const status = document.getElementById("connection-status");
    status.textContent = "On device";
    window.addEventListener("pulse-status", event => {
      status.textContent = event.detail;
      status.classList.toggle("status-warning", /offline|partial|unavailable|failed|incomplete/i.test(event.detail));
    });
    window.addEventListener("pulse-updated", async () => {
      state.rankings = await fetchJson("/api/rankings");
      setPublicBoards(state.publicBoards);
      state.briefing = await fetchJson("/api/briefing");
      await Promise.allSettled([loadLibrary(),loadPublicBenchmarks(),loadNews(),loadVideos(),loadCompanyVideos(),loadModels(),loadAiPicks(),loadChatModels()]);
      renderBriefing();
      renderRankings();
    });
  }

  const [rankingsR, newsR, briefingR] = await Promise.allSettled([
    fetchJson("/api/rankings"),
    fetchJson(`/api/news?limit=500&period=${state.newsPeriod}&category=${state.newsCategory}`),
    fetchJson("/api/briefing"),
    loadPublicBenchmarks(),
  ]);

  let anyOk = false;

  if (rankingsR.status === "fulfilled") {
    state.rankings = rankingsR.value;
    setPublicBoards(state.publicBoards);
    anyOk = true;
  } else {
    console.error(rankingsR.reason);
  }

  if (newsR.status === "fulfilled") {
    const newsPayload = newsR.value;
    state.news = newsPayload.items ?? (Array.isArray(newsPayload) ? newsPayload : []);
    state.newsUpdatedAt = newsPayload.updatedAt ?? null;
    anyOk = true;
  } else {
    console.error(newsR.reason);
  }

  if (briefingR.status === "fulfilled") {
    state.briefing = briefingR.value;
    anyOk = true;
  } else {
    console.error(briefingR.reason);
  }

  await Promise.allSettled([
    loadLibrary(),
    loadModels().catch((err) => console.error(err)),
    loadStack().catch((err) => console.error(err)),
    loadAiPicks("today").catch((err) => console.error(err)),
    loadVideos().catch((err) => console.error(err)),
    loadCompanyVideos().catch((err) => console.error(err)),
    loadChatModels().catch((err) => console.error(err)),
  ]);

  renderBriefing();
  renderNews();
  renderAiPicks();
  renderCreators();
  renderCompanyVideos();
  renderRankings();

  document.querySelectorAll("#rankings-table th.sortable").forEach((th) => {
    th.tabIndex = 0;
    th.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); th.click(); }
    });
    th.addEventListener("click", () => onSortHeaderClick(th.dataset.sort));
  });
  updateSortHeaders();

  if (!anyOk) {
    document.getElementById("briefing").innerHTML =
      `<p class="muted">Cannot reach AI Pulse server. Run <code>npm run dev</code> in the ai-pulse folder.</p>`;
  }
}

init().then(() => mobile?.start());
