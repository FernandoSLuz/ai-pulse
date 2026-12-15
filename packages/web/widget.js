import { liveModel } from "./shared/measurements.js";
import { externalLink as safeUrl } from "./shared/urls.js";
const rowsEl = document.getElementById("widget-rows");
const headline = document.getElementById("widget-headline");
const healthEl = document.getElementById("widget-health");
const stackEl = document.getElementById("widget-stack");
const searchEl = document.getElementById("widget-search");
const scrollEl = document.getElementById("widget-scroll");
const countEl = document.getElementById("widget-count");
const aipickEl = document.getElementById("widget-aipick");
const creatorEl = document.getElementById("widget-creator");
let stack = null;
let rankings = null;
let maxHeight = 780;
let query = "";
let sortKey = "intelligence";
let sortDir = "desc";
const MAX_DEFAULT_ROWS = 25;
const MAX_SEARCH_ROWS = 30;
const ROW_HEIGHT = 21;

const ROLE_META = {
  primary: { short: "Pri", label: "Primary", className: "role-primary" },
  secondary: { short: "Bud", label: "Budget", className: "role-secondary" },
  free: { short: "Free", label: "Free", className: "role-free" },
};

const SORTABLE = {
  name: { key: "name", type: "string", defaultDir: "asc", label: "Model" },
  intelligence: { key: "intelligence", type: "number", defaultDir: "desc", label: "Int" },
  frontier: { key: "frontier", type: "number", defaultDir: "desc", label: "Code" },
  reasoning: { key: "reasoning", type: "number", defaultDir: "desc", label: "Reas" },
  priceBlended: { key: "priceBlended", type: "number", defaultDir: "asc", label: "$/1M" },
  speed: { key: "speed", type: "number", defaultDir: "desc", label: "Spd" },
  accessibilityScore: { key: "accessibilityScore", type: "number", defaultDir: "desc", label: "Acc" },
};

function sortModels(models) {
  const col = SORTABLE[sortKey];
  if (!col) return models;
  return [...models].sort((a, b) => {
    if (col.type === "string") {
      const va = String(a[col.key] ?? "").toLowerCase();
      const vb = String(b[col.key] ?? "").toLowerCase();
      return sortDir === "asc" ? va.localeCompare(vb) : vb.localeCompare(va);
    }
    const va = a[col.key];
    const vb = b[col.key];
    const am = !Number.isFinite(va);
    const bm = !Number.isFinite(vb);
    if (am || bm) { if (am && bm) return 0; return am ? 1 : -1; }
    return sortDir === "asc" ? va - vb : vb - va;
  });
}

function updateSortHeaders() {
  document.querySelectorAll(".widget-table th.sortable").forEach((th) => {
    const key = th.dataset.sort;
    const col = SORTABLE[key];
    const arrow = sortKey === key ? (sortDir === "asc" ? " ▲" : " ▼") : "";
    th.textContent = (col?.label ?? key) + arrow;
    th.classList.toggle("sort-active", sortKey === key);
    th.classList.toggle("sort-asc", sortKey === key && sortDir === "asc");
    th.classList.toggle("sort-desc", sortKey === key && sortDir === "desc");
  });
}

function onHeaderClick(key) {
  if (!SORTABLE[key]) return;
  if (sortKey === key) {
    sortDir = sortDir === "asc" ? "desc" : "asc";
  } else {
    sortKey = key;
    sortDir = SORTABLE[key].defaultDir;
  }
  updateSortHeaders();
  render();
}

if (window.aiPulse?.getMaxHeight) {
  window.aiPulse.getMaxHeight().then((h) => { maxHeight = h; fitWindow(); });
}

function fmt(n) { return n == null || !Number.isFinite(Number(n)) || Number(n) < 0 ? "—" : Math.round(Number(n) * 10) / 10; }
function fmtPrice(n) {
  if (n == null || !Number.isFinite(Number(n)) || Number(n) < 0) return "—";
  const amount = Number(n);
  if (amount > 0 && amount < 0.000001) return "<$0.000001";
  if (amount === 0) return "$0.00";
  let text = amount.toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
  if (!text.includes(".")) text += ".00";
  else while (text.split(".")[1].length < 2) text += "0";
  return "$" + text;
}
function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function escapeAttr(s) { return escapeHtml(s).replace(/"/g, "&quot;"); }


function cleanHeadline(text) {
  return String(text).replace(/\((\d+\.\d{2,})\)/g, (_, n) => `(${Number(n).toFixed(1)})`);
}

function shortAccess(a) {
  if (!a) return "—";
  if (/Open weights|Open source/i.test(a)) return "Open";
  if (/Unknown/i.test(a)) return "?";
  if (a.includes("Gated")) return "Gated";
  if (a.includes("Proprietary")) return "Closed";
  return "?";
}

function winnerMark(slug, winners) {
  if (!winners) return "";
  if (winners.overall === slug) return "★";
  if (winners.price === slug) return "$";
  if (winners.speed === slug) return "S";
  return "";
}

function shortName(name) {
  return String(name)
    .replace(/\s*\((?:Adaptive Reasoning|Non-reasoning|reasoning|Non-thinking|thinking)[^)]*\)/gi, "")
    .replace(/\s*\([^)]{18,}\)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function displayLimit() {
  return query.trim() ? MAX_SEARCH_ROWS : MAX_DEFAULT_ROWS;
}

function filterModels(models) {
  const q = query.trim().toLowerCase();
  if (!q) return models;
  return models.filter((m) =>
    m.name.toLowerCase().includes(q) ||
    m.creator.toLowerCase().includes(q) ||
    m.slug.toLowerCase().includes(q) ||
    (m.accessibility && m.accessibility.toLowerCase().includes(q))
  );
}

function resolveSlug(slug) {
  return rankings?.variantAliases?.[slug] ?? slug;
}

/** Map slug → stack roles (a model can appear in multiple roles). */
function stackRoleMap() {
  const map = new Map();
  for (const e of stack?.entries ?? []) {
    if (!e.modelSlug) continue;
    const slug = resolveSlug(e.modelSlug);
    const list = map.get(slug) ?? [];
    list.push(e);
    map.set(slug, list);
  }
  return map;
}

function intelRankIndex(slug) {
  if (!rankings?.models?.length) return -1;
  const resolved = resolveSlug(slug);
  const byIntel = [...rankings.models].sort((a, b) => b.intelligence - a.intelligence);
  return byIntel.findIndex((m) => m.slug === resolved);
}

function leaderIntel() {
  if (!rankings?.models?.length) return 0;
  return Math.max(...rankings.models.map((m) => m.intelligence || 0));
}

function renderStackStrip() {
  const entries = (stack?.entries ?? []).filter((e) => e.modelSlug);
  const gaps = stack?.roleGaps ?? [];
  const top = leaderIntel();

  if (!entries.length && !gaps.length) {
    stackEl.innerHTML = `<div class="widget-stack-empty">Set picks in My Stack on the dashboard to see where you stand.</div>`;
    return;
  }

  const cards = entries.map((e) => {
    const meta = ROLE_META[e.role] || { short: e.role, label: e.role, className: "role-primary" };
    const model = rankings?.models?.find((m) => m.slug === resolveSlug(e.modelSlug));
    const rank = intelRankIndex(e.modelSlug);
    const intel = model?.intelligence ?? null;
    const delta = top && intel !== null ? intel - top : 0;
    const providers = (e.providers ?? []).join(", ") || "—";
    const rankLabel = rank >= 0 ? `#${rank + 1}` : "—";
    const deltaLabel = !model
      ? "not in board"
      : delta >= -0.05
        ? "at top"
        : `${delta.toFixed(1)} vs #1`;

    return `<div class="stack-pick ${meta.className}" title="${escapeAttr(meta.label)} · ${escapeAttr(providers)}">
      <div class="stack-pick-role">${escapeHtml(meta.label)}</div>
      <div class="stack-pick-name">${escapeHtml(shortName(e.modelName || e.modelSlug))}</div>
      <div class="stack-pick-stand">
        <span class="stack-pick-rank">${rankLabel}</span>
        <span class="stack-pick-intel">${fmt(intel)}</span>
        <span class="stack-pick-delta">${escapeHtml(deltaLabel)}</span>
      </div>
    </div>`;
  });

  const gapCards = gaps.map((g) => {
    const meta = ROLE_META[g.role] || { short: g.role, label: g.role, className: "role-free" };
    return `<div class="stack-pick stack-pick-gap ${meta.className}">
      <div class="stack-pick-role">Missing ${escapeHtml(meta.label)}</div>
      <div class="stack-pick-name">Try ${escapeHtml(shortName(g.modelName))}</div>
      <div class="stack-pick-stand"><span class="stack-pick-delta">add on dashboard</span></div>
    </div>`;
  });

  stackEl.innerHTML = `<div class="widget-stack-row">${cards.join("")}${gapCards.join("")}</div>`;
}

function roleCell(entries) {
  if (!entries?.length) return `<td class="c-role"></td>`;
  return `<td class="c-role">${entries.map((e) => {
    const meta = ROLE_META[e.role] || { short: "?", className: "role-primary" };
    return `<span class="role-pill ${meta.className}" title="${escapeAttr(meta.label || e.role)}">${escapeHtml(meta.short)}</span>`;
  }).join("")}</td>`;
}

function render() {
  renderStackStrip();

  if (!rankings?.models?.length) {
    rowsEl.innerHTML = '<tr><td colspan="9" class="widget-empty">Waiting for data…</td></tr>';
    countEl.textContent = "";
    fitWindow();
    return;
  }

  const rolesBySlug = stackRoleMap();
  const winners = rankings.winners;
  const live = liveModel(rankings.models[0]);
  SORTABLE.intelligence.label = live ? "LB" : "AA";
  SORTABLE.reasoning.label = live ? "Reas" : "Agent";
  document.querySelector('th[data-sort="intelligence"]').title = rankings.models[0].indexVersion ?? "Overall score";
  document.querySelector('th[data-sort="frontier"]').title = live ? "LiveBench Coding / 100" : "AA Coding Index";
  document.querySelector('th[data-sort="reasoning"]').title = live ? "LiveBench Reasoning / 100" : "AA Agentic Index";
  updateSortHeaders();
  const all = rankings.models.map(m => ({...m,
    frontier:m.evaluations?.Coding ?? m.evaluations?.coding, reasoning:live ? m.evaluations?.Reasoning : m.evaluations?.agentic,
    speed:m.speed || null,
  }));
  const filtered = sortModels(filterModels(all));
  const limit = displayLimit();
  const visible = filtered.slice(0, limit);
  const enableScroll = Boolean(query.trim()) && filtered.length > MAX_SEARCH_ROWS;

  // Keep stack picks visible even if outside top N (when not searching)
  let rows = visible;
  if (!query.trim()) {
    const shown = new Set(visible.map((m) => m.slug));
    const extras = [];
    for (const slug of rolesBySlug.keys()) {
      if (shown.has(slug)) continue;
      const m = all.find((x) => x.slug === resolveSlug(slug));
      if (m) extras.push(m);
    }
    if (extras.length) rows = [...extras, ...visible];
  }

  if (filtered.length === 0) {
    rowsEl.innerHTML = '<tr><td colspan="9" class="widget-empty">No models match your search</td></tr>';
    countEl.textContent = query ? `0 of ${all.length} models` : "";
    fitWindow();
    return;
  }

  rowsEl.innerHTML = rows.map((m, i) => {
    const mineEntries = rolesBySlug.get(m.slug);
    const isMine = Boolean(mineEntries?.length);
    const win = winnerMark(m.slug, winners);
    // Rank by intelligence standing, not display order
    const standing = intelRankIndex(m.slug);
    const rankNum = standing >= 0 ? standing + 1 : i + 1;
    const rank = win ? `${rankNum}<span class="widget-win">${win}</span>` : String(rankNum);
    const modelUrl = safeUrl(m.url);
    const rowClass = `${isMine ? "is-mine" : ""} ${standing === 0 ? "is-top" : ""} ${modelUrl ? "is-link" : ""}`.trim();
    const dataHref = modelUrl ? ` data-href="${escapeAttr(modelUrl)}"` : "";
    const label = shortName(m.displayName ?? m.name);
    const roleTitles = (mineEntries ?? []).map((e) => ROLE_META[e.role]?.label || e.role).join(", ");
    const variantTitle = (m.variants?.length)
      ? `+${m.variants.length} variantes: ${m.variants.map((v) => v.name).join(", ")}`
      : "";
    const hover = [m.displayName ?? m.name, m.creator, roleTitles ? `Your ${roleTitles}` : "", variantTitle, modelUrl ? "click to open" : ""]
      .filter(Boolean)
      .join(" · ");

    return `
    <tr class="${rowClass}"${dataHref} title="${escapeAttr(hover)}">
      <td class="c-rank">${rank}</td>
      ${roleCell(mineEntries)}
      <td class="c-name ${sortKey === "name" ? "c-sort-active" : ""}">${escapeHtml(label)}</td>
      <td class="c-num c-intel ${sortKey === "intelligence" ? "c-sort-active" : ""}">${fmt(m.intelligence)}</td>
      <td class="c-num ${sortKey === "frontier" ? "c-sort-active" : ""}">${fmt(m.frontier)}</td>
      <td class="c-num ${sortKey === "reasoning" ? "c-sort-active" : ""}">${fmt(m.reasoning)}</td>
      <td class="c-num ${sortKey === "priceBlended" ? "c-sort-active" : ""}" title="USD/1M input ${m.priceInput == null ? "—" : m.priceInput} · output ${m.priceOutput == null ? "—" : m.priceOutput} · blended 3:1 ${m.priceBlended == null ? "—" : m.priceBlended}">${fmtPrice(m.priceBlended)}</td>
      <td class="c-num ${sortKey === "speed" ? "c-sort-active" : ""}">${fmt(m.speed)}</td>
      <td class="c-acc ${sortKey === "accessibilityScore" ? "c-sort-active" : ""}">${shortAccess(m.accessibility)}</td>
    </tr>`;
  }).join("");

  rowsEl.querySelectorAll("tr[data-href]").forEach((tr) => {
    tr.addEventListener("click", () => {
      const url = tr.getAttribute("data-href");
      if (url) window.open(url, "_blank", "noopener");
    });
  });

  if (query) {
    countEl.textContent = filtered.length > visible.length
      ? `${visible.length} of ${filtered.length} matches`
      : `${filtered.length} match${filtered.length === 1 ? "" : "es"}`;
  } else {
    const pickCount = rolesBySlug.size;
    countEl.textContent = all.length > MAX_DEFAULT_ROWS
      ? `Top ${visible.length} of ${all.length}${pickCount ? ` · ${pickCount} pick${pickCount === 1 ? "" : "s"}` : ""} · search for more`
      : `${all.length} models`;
  }

  if (rankings.health?.stale && rankings.health.warning) {
    healthEl.textContent = rankings.health.warning;
    healthEl.classList.remove("hidden");
  } else {
    healthEl.textContent = "";
    healthEl.classList.add("hidden");
  }

  scrollEl.classList.toggle("is-scrollable", enableScroll);
  fitWindow();
}

function fitWindow() {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const isScrollable = scrollEl.classList.contains("is-scrollable");
      const thead = scrollEl.querySelector("thead");
      const theadH = thead?.offsetHeight ?? 26;
      const tbody = rowsEl;

      document.documentElement.style.setProperty("--widget-row-h", `${ROW_HEIGHT}px`);

      if (isScrollable) {
        scrollEl.style.overflowY = "auto";
        scrollEl.style.maxHeight = `${MAX_DEFAULT_ROWS * ROW_HEIGHT + theadH}px`;
      } else {
        scrollEl.style.overflowY = "hidden";
        scrollEl.style.maxHeight = "none";
      }

      const tableH = isScrollable
        ? MAX_DEFAULT_ROWS * ROW_HEIGHT + theadH
        : tbody.offsetHeight + theadH;
      const chrome =
        headline.offsetHeight +
        (aipickEl.classList.contains("hidden") ? 0 : aipickEl.offsetHeight) +
        (creatorEl.classList.contains("hidden") ? 0 : creatorEl.offsetHeight) +
        (healthEl.classList.contains("hidden") ? 0 : healthEl.offsetHeight) +
        stackEl.offsetHeight +
        searchEl.offsetHeight +
        countEl.offsetHeight +
        52;
      const needed = chrome + tableH + 4;
      window.aiPulse?.resizeWidget?.(Math.min(maxHeight, needed));
    });
  });
}

searchEl.addEventListener("input", (e) => {
  query = e.target.value;
  render();
});

function renderAiPickStrip(items) {
  const top = items?.[0];
  if (!safeUrl(top?.link)) {
    aipickEl.classList.add("hidden");
    aipickEl.innerHTML = "";
    return;
  }
  aipickEl.classList.remove("hidden");
  aipickEl.innerHTML = `<div class="label">Highlight</div><a href="${escapeAttr(safeUrl(top.link))}" target="_blank" rel="noopener noreferrer">${escapeHtml(top.title)}</a>`;
}

function renderCreatorStrip(items) {
  const top = items?.[0];
  if (!safeUrl(top?.link)) {
    creatorEl.classList.add("hidden");
    creatorEl.innerHTML = "";
    return;
  }
  creatorEl.classList.remove("hidden");
  creatorEl.innerHTML = `<div class="label">${escapeHtml(top.channel)}</div><a href="${escapeAttr(safeUrl(top.link))}" target="_blank" rel="noopener noreferrer">${escapeHtml(top.title)}</a>`;
}

async function load() {
  try {
    [rankings, stack] = await Promise.all([
      fetch("/api/rankings").then((r) => r.json()),
      fetch("/api/stack").then((r) => r.json()),
    ]);
    const [briefing, picks, videos] = await Promise.all([
      fetch("/api/briefing").then((r) => r.json()),
      fetch("/api/news?view=ai_pick&period=today&limit=3").then((r) => r.json()),
      fetch("/api/videos?limit=3").then((r) => r.json()),
    ]);
    if (briefing?.headline) headline.textContent = cleanHeadline(briefing.headline);
    renderAiPickStrip(picks?.items);
    renderCreatorStrip(videos?.items);
    render();
  } catch {
    headline.textContent = "Server offline";
    fitWindow();
  }
}

const proto = location.protocol === "https:" ? "wss" : "ws";
function connectWs() {
  const ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.addEventListener("message", (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === "theme") {
        const link = document.getElementById("theme-css");
        if (link) link.href = "/theme.css?v=" + ((msg.payload && msg.payload.version) || Date.now());
      }
    } catch {
      /* not our message */
    }
  });
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === "rankings") { rankings = msg.payload; render(); }
    if (msg.type === "stack") { stack = msg.payload; render(); }
    if (msg.type === "briefing" && msg.payload?.headline) {
      headline.textContent = cleanHeadline(msg.payload.headline);
      fitWindow();
    }
    if (msg.type === "ai_picks") {
      renderAiPickStrip(msg.payload?.today);
      fitWindow();
    }
    if (msg.type === "videos") {
      renderCreatorStrip(msg.payload?.items);
      fitWindow();
    }
  };
  ws.onclose = () => setTimeout(connectWs, 3000);
}

load();
connectWs();
setInterval(load, 120000);

document.querySelectorAll(".widget-table th.sortable").forEach((th) => {
  th.addEventListener("click", (e) => {
    e.stopPropagation();
    onHeaderClick(th.dataset.sort);
  });
});
updateSortHeaders();
