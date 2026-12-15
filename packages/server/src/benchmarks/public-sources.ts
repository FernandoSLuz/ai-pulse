import { preferences } from "../sources.js";
import { getMeta, setMeta } from "../db.js";

import { loadLive, finiteScore, type PublicBoard, type PublicBoardRow, type PublicBenchmarks } from "../shared/livebench.js";
import { definitions, emptyBoard, parseSwe, SWE_URL } from "../shared/boards.js";
import { readLimitedText } from "../fetchers/limited.js";
export type { PublicBoardColumn, PublicBoardRow, PublicBoard, PublicBenchmarks } from "../shared/livebench.js";

const MAX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const REFRESH_COOLDOWN_MS = 60_000;
const POLL_INTERVAL_MS = 2 * 60 * 60 * 1000;
const cache = new Map<string, PublicBoard>();
const hydrated = new Set<string>();
let refreshPromise: Promise<void> | null = null;
let lastRefreshMs = 0;
let timer: NodeJS.Timeout | undefined;
let generation = 0;
let stopped = false;
let activeController: AbortController | null = null;

for (const def of definitions) cache.set(def.id, emptyBoard(def));

function metaKey(id: string): string { return `public_benchmark_${id}_snapshot_v3`; }
function validSnapshot(value: unknown): value is PublicBoard {
  if (!value || typeof value !== "object") return false;
  const b = value as PublicBoard;
  return typeof b.id === "string" && typeof b.name === "string" &&
    typeof b.description === "string" && typeof b.sourceUrl === "string" &&
    typeof b.methodologyUrl === "string" && typeof b.metricLabel === "string" &&
    Array.isArray(b.rows) && b.rows.every((row) => row && typeof row === "object" &&
      typeof (row as PublicBoardRow).id === "string" && typeof (row as PublicBoardRow).name === "string" &&
      (finiteScore((row as PublicBoardRow).score) !== null || (row as PublicBoardRow).score === null)) &&
    Array.isArray(b.columns) && b.columns.every((column) => column && typeof column.key === "string" && typeof column.label === "string") &&
    (b.fetchedAt === null || typeof b.fetchedAt === "string") &&
    (b.sourceUpdatedAt === null || typeof b.sourceUpdatedAt === "string") &&
    (b.error === null || typeof b.error === "string");
}
function hydrate(def: typeof definitions[number]): PublicBoard {
  const current = cache.get(def.id)!;
  if (!hydrated.has(def.id)) {
    const raw = getMeta(metaKey(def.id));
    if (raw) {
      try { const snapshot = JSON.parse(raw) as unknown; if (validSnapshot(snapshot) && snapshot.id === def.id) cache.set(def.id, snapshot); } catch { /* invalid cache stays ignored */ }
    }
    hydrated.add(def.id);
  }
  return cache.get(def.id) ?? current;
}

async function fetchText(url: string, signal: AbortSignal): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const relay = () => controller.abort();
  signal.addEventListener("abort", relay, { once: true });
  try {
    const response = await fetch(url, { redirect:"error", headers: { Accept: "application/json,text/csv,text/plain,*/*", "User-Agent": "AI-Pulse/2.1" }, signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await readLimitedText(response, MAX_BYTES);
  } finally { clearTimeout(timeout); signal.removeEventListener("abort", relay); }
}

async function refreshOne(def: typeof definitions[number], signal: AbortSignal): Promise<void> {
  const current = hydrate(def); const fetchedAt = new Date().toISOString();
  try {
    if (def.kind === "live") {
      const next = await loadLive((url) => fetchText(url, signal), current.sourceVersion);
      if (stopped) return; cache.set(def.id, next); setMeta(metaKey(def.id), JSON.stringify(next));
    } else {
      const parsed = parseSwe(await fetchText(SWE_URL, signal));
      const next = { ...current, columns: [], rows: parsed.rows, sourceVersion: null, fetchedAt, sourceUpdatedAt: parsed.sourceUpdatedAt, sourceUpdatedLabel: "Latest submission", error: null, stale: false };
      if (stopped) return; cache.set(def.id, next); setMeta(metaKey(def.id), JSON.stringify(next));
    }
  } catch (err) {
    if (stopped) return;
    cache.set(def.id, { ...current, error: err instanceof Error ? err.message : String(err), stale: true });
  }
}

function withFreshness(board: PublicBoard): PublicBoard {
  if (!board.fetchedAt) return board;
  const fetched = Date.parse(board.fetchedAt);
  const stale = board.stale || (Number.isFinite(fetched) && Date.now() - fetched > POLL_INTERVAL_MS * 2);
  return stale === board.stale ? board : { ...board, stale };
}
export function getPublicBenchmarks(): PublicBenchmarks {
  return { boards: definitions.map(hydrate).map(withFreshness).map((board) => ({ ...board, rows: [...board.rows].sort((a, b) => (b.score ?? -1) - (a.score ?? -1)) })) };
}
export async function refreshPublicBenchmarks(): Promise<void> {
  if (refreshPromise) return refreshPromise;
  if (Date.now() - lastRefreshMs < REFRESH_COOLDOWN_MS) return;
  lastRefreshMs = Date.now(); const controller = new AbortController(); activeController = controller; const runGeneration = generation;
  refreshPromise = Promise.all(definitions.map((def) => refreshOne(def, controller.signal))).then(() => undefined).finally(() => {
    if (runGeneration !== generation) controller.abort();
    if (activeController === controller) activeController = null;
    refreshPromise = null;
  });
  return refreshPromise;
}
export function startPublicBenchmarkPolling(onUpdate?: () => void): void {
  stopped = false; generation++;
  if (preferences().automatic) void refreshPublicBenchmarks().then(() => { if (!stopped) onUpdate?.(); }).catch(() => { if (!stopped) onUpdate?.(); });
  timer = setInterval(() => preferences().automatic && void refreshPublicBenchmarks().then(() => { if (!stopped) onUpdate?.(); }).catch(() => { if (!stopped) onUpdate?.(); }), POLL_INTERVAL_MS); timer.unref?.();
}
export function stopPublicBenchmarkPolling(): void {
  stopped = true;
  generation++;
  activeController?.abort();
  activeController = null;
  if (timer) clearInterval(timer);
  timer = undefined;
}
