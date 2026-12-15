import { finiteScore, type PublicBoardRow, type PublicBoard } from "./livebench.js";
import { externalLink } from "./urls.js";

export const SWE_URL = "https://raw.githubusercontent.com/SWE-bench/swe-bench.github.io/master/data/leaderboards.json";
export const definitions = [
  {
    id: "livebench",
    name: "LiveBench 2.0",
    description: "Category scores and suite weights published by LiveBench.",
    sourceUrl: "https://livebench.ai/",
    methodologyUrl: "https://livebench.ai/",
    kind: "live" as const,
  },
  {
    id: "swe-bench-verified",
    name: "Archive · SWE-bench Verified",
    description: "Historical agent + model submissions. Different harnesses, test-set contamination and grading issues limit comparisons. Excluded from recommendations.",
    sourceUrl: "https://www.swebench.com/",
    methodologyUrl: "https://github.com/SWE-bench/SWE-bench",
    kind: "swe" as const,
  },
];

export function emptyBoard(def: typeof definitions[number]): PublicBoard {
  return {
    id: def.id, name: def.name, description: def.description,
    sourceUrl: def.sourceUrl, methodologyUrl: def.methodologyUrl,
    metricLabel: def.kind === "live" ? "Weighted score / 100" : "Resolved issues (%)",
    entityLabel: def.kind === "live" ? "Model" : "Agent + model",
    sourceUpdatedLabel: def.kind === "live" ? "Suite release" : "Latest submission",
    sourceVersion: null, columns: [], rows: [], fetchedAt: null,
    sourceUpdatedAt: null, error: null, stale: false,
  };
}
export function parseSwe(text: string): { rows: PublicBoardRow[]; sourceUpdatedAt: string | null } {
  const json = JSON.parse(text) as { leaderboards?: Array<{ name?: string; results?: Array<Record<string, unknown>> }> };
  const board = json.leaderboards?.find((b) => b.name === "Verified");
  if (!board?.results?.length) throw new Error("SWE-bench Verified schema missing");
  const rows: PublicBoardRow[] = []; let latest: string | null = null;
  for (const raw of board.results) {
    const score = finiteScore(raw.resolved); if (score === null) continue;
    const agent = typeof raw.agent === "string" ? raw.agent : "Unknown agent";
    const model = typeof raw.model_display === "string" && raw.model_display.trim() ? raw.model_display.trim() : "Unknown model";
    const suppliedName = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : "";
    const name = suppliedName || `${agent} + ${model}`;
    const date = typeof raw.date === "string" && !Number.isNaN(Date.parse(raw.date)) ? raw.date : undefined;
    if (date && (!latest || date > latest)) latest = date;
    const warning = typeof raw.warning === "string" && raw.warning.trim() ? raw.warning.trim() : undefined;
    rows.push({
      id: typeof raw.folder === "string" ? raw.folder : name,
      name,
      score,
      values: { resolved: score },
      url: externalLink(raw.site) || "https://www.swebench.com/",
      testedAt: date,
      detail: `agent: ${agent} · model: ${model}`,
      status: raw.checked === true ? "checked" : "not marked checked",
      warning,
    });
  }
  if (!rows.length) throw new Error("SWE-bench Verified has no valid scores");
  return { rows, sourceUpdatedAt: latest };
}
