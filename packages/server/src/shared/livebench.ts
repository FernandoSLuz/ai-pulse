export interface PublicBoardColumn { key: string; label: string; }
export interface PublicBoardRow {
  id: string;
  name: string;
  score: number | null;
  values: Record<string, number | null>;
  url?: string;
  testedAt?: string;
  detail?: string;
  status?: string;
  warning?: string;
}
export interface PublicBoard {
  id: string;
  name: string;
  description: string;
  sourceUrl: string;
  methodologyUrl: string;
  metricLabel: string;
  entityLabel?: string;
  sourceUpdatedLabel?: string;
  sourceVersion: string | null;
  columns: PublicBoardColumn[];
  rows: PublicBoardRow[];
  fetchedAt: string | null;
  sourceUpdatedAt: string | null;
  error: string | null;
  stale: boolean;
}
export interface PublicBenchmarks { boards: PublicBoard[]; }

export function finiteScore(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) return null;
  return value;
}
function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ""; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (quoted && text[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (c === "," && !quoted) { row.push(cell); cell = ""; }
    else if ((c === "\n" || c === "\r") && !quoted) { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); if (row.some(Boolean)) rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (quoted) throw new Error("Unterminated CSV field");
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function categoryMean(row: Record<string, string>, tasks: string[]): number | null {
  const values = tasks.map((key) => {
    const raw = row[key]?.trim();
    if (!raw || /^n\/a$/i.test(raw)) return null;
    if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) return Number.NaN;
    const score = finiteScore(Number(raw));
    if (score === null) return Number.NaN;
    return score;
  });
  if (values.some((value) => value === null) || values.length === 0) return null;
  return (values as number[]).reduce((a, b) => a + b, 0) / values.length;
}

export function parseLive(csv: string, metadata: string, version: string) {
  const data = JSON.parse(metadata);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid LiveBench categories");
  const { _overall_weights, ...raw } = data;
  const categories = raw as Record<string, string[]>;
  const names = Object.keys(categories);
  const weights: Record<string, number> = _overall_weights ?? {};
  if (!names.length || names.some(key => !Array.isArray(categories[key]) || !categories[key].length ||
      categories[key].some(task => typeof task !== "string" || !task.trim()))) throw new Error("Invalid LiveBench suites");
  const tasks = Object.values(categories).flat();
  if (names.some(key => !key.trim() || Object.hasOwn(Object.prototype, key)) ||
      tasks.includes("model") || new Set(tasks).size !== tasks.length) throw new Error("Ambiguous LiveBench suites");
  if (_overall_weights === null || typeof weights !== "object" || Array.isArray(weights) ||
      Object.entries(weights).some(([key, value]) => !Object.hasOwn(categories, key) ||
        typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 100)) throw new Error("Invalid LiveBench weights");

  const [headers, ...dataRows] = parseCsv(csv);
  if (!headers || headers[0] !== "model" || new Set(headers).size !== headers.length ||
      Object.values(categories).flat().some(task => !headers.includes(task))) throw new Error("Invalid LiveBench CSV columns");
  const seen = new Set<string>();
  const rows: PublicBoardRow[] = [];
  for (const cells of dataRows) {
    const id = cells[0]?.trim();
    if (!id || seen.has(id) || cells.length !== headers.length) throw new Error("Invalid LiveBench CSV row");
    seen.add(id);
    const row = Object.fromEntries(headers.map((key, i) => [key, cells[i]]));
    let invalid = false;
    const values = Object.fromEntries(names.map(key => {
      const score = categoryMean(row, categories[key]);
      if (Number.isNaN(score)) { invalid = true; return [key, null]; }
      return [key, score];
    })) as Record<string, number | null>;
    let total = 0, weightSum = 0, count = 0;
    for (const key of names) {
      const score = values[key];
      if (score == null) continue;
      const weight = weights[key] ?? 1;
      total += score * weight;
      weightSum += weight;
      count++;
    }
    // LiveBench 2.0 renormalizes weights over measured suites. Zero is a score.
    const complete = count === names.length;
    const score = !invalid && weightSum && (complete || _overall_weights) ? total / weightSum : null;
    rows.push({ id, name: id, score, values, url: LIVE_ROOT,
      warning: invalid ? "Invalid source score · no aggregate" : complete ? undefined : "Partial coverage · " + count + "/" + names.length + " suites" });
  }
  if (!rows.some(row => row.score !== null)) throw new Error("No scored LiveBench rows for " + version);
  return { rows, columns: names.map(key => ({ key, label: weights[key] ? key + " ×" + weights[key] : key })) };
}

export const LIVE_ROOT = "https://livebench.ai/";
export const REVIEWED_SUITE = "20261106";
export type ReadText = (url: string) => Promise<string>;

function validStamp(value: string): boolean {
  if (!/^20\d{6}$/.test(value)) return false;
  const date = value.slice(0,4) + "-" + value.slice(4,6) + "-" + value.slice(6);
  const ms = Date.parse(date);
  return Number.isFinite(ms) && ms <= Date.now() && new Date(ms).toISOString().slice(0,10) === date;
}

export function liveStamp(bundle: string): string {
  // Read only the release list that seeds the official v2 timeline.
  // Never execute downloaded JavaScript or follow an arbitrary script URL.
  const lists = [...bundle.matchAll(/\[\s*"20\d{6}"(?:\s*,\s*"20\d{6}")*\s*\]/g)]
    .map(m => JSON.parse(m[0]) as string[])
    .filter(list => list.includes(REVIEWED_SUITE) && list.every(validStamp));
  if (lists.length !== 1) throw new Error("LiveBench release discovery unavailable");
  return lists[0].sort().at(-1)!;
}

export async function loadLive(read: ReadText, previous?: string | null): Promise<PublicBoard> {
  const last = previous?.replaceAll("-", "") ?? "";
  let stamp = validStamp(last) && last > REVIEWED_SUITE ? last : REVIEWED_SUITE;
  let error: string | null = null;
  try {
    const html = await read(LIVE_ROOT);
    const asset = /<script\b[^>]*\bsrc=["']\.?\/?(static\/js\/main\.[a-f0-9]{6,64}\.js)["']/i.exec(html)?.[1];
    if (!asset) throw new Error("Missing LiveBench asset");
    const latest = liveStamp(await read(LIVE_ROOT + asset));
    if (latest < stamp) throw new Error("LiveBench returned an older suite");
    stamp = latest;
  } catch {
    error = "Could not verify the latest release. Showing the last known suite.";
  }
  const base = LIVE_ROOT + "data/" + stamp + "/";
  const [table, categories] = await Promise.all([read(base + "table.csv"), read(base + "categories.json")]);
  const version = stamp.slice(0,4) + "-" + stamp.slice(4,6) + "-" + stamp.slice(6);
  const parsed = parseLive(table, categories, version);
  return {
    id: "livebench", name: "LiveBench 2.0", sourceUrl: LIVE_ROOT, methodologyUrl: base + "notes.json",
    description: "Single runs on a 0–100 scale. Overall uses the suite weights supplied by LiveBench. Missing suites are excluded and flagged. Zeroes count. See the suite notes for model effort settings and task grading.",
    metricLabel: "Weighted score / 100", entityLabel: "Configuration", sourceUpdatedLabel: "Suite release",
    sourceVersion: version, sourceUpdatedAt: null, fetchedAt: new Date().toISOString(),
    ...parsed, rows: parsed.rows.sort((a,b) => (b.score ?? -1) - (a.score ?? -1)), error, stale: Boolean(error),
  };
}
