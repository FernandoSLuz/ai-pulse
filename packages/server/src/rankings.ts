import { computeWinners } from "./shared/winners.js";
export { computeWinners };
import type { CategoryWinners, ModelRecord, RankingsSnapshot } from "./types.js";
import { collapseVariants } from "./collapse-variants.js";
import { getMeta, setMeta } from "./db.js";
import { withModelLinks } from "./model-links.js";
import { DEFAULT_POLL_INTERVAL_MS, evaluatePollHealth, getLastPollAt } from "./poll-health.js";

export function computeBlendedPrice(input: number, output: number): number {
  return input * 0.75 + output * 0.25;
}

export function buildRankingsSnapshot(
  models: ModelRecord[],
  configuredPollMs = Number(process.env.AA_POLL_INTERVAL_MS) > 0 && Number.isFinite(Number(process.env.AA_POLL_INTERVAL_MS)) ? Number(process.env.AA_POLL_INTERVAL_MS) : DEFAULT_POLL_INTERVAL_MS,
): RankingsSnapshot {
  const sorted = [...models].sort((a, b) => {
    const aFinite = Number.isFinite(a.intelligence);
    const bFinite = Number.isFinite(b.intelligence);
    if (aFinite !== bFinite) return aFinite ? -1 : 1;
    if (aFinite && bFinite && b.intelligence !== a.intelligence) return b.intelligence - a.intelligence;
    return a.slug.localeCompare(b.slug);
  });
  const collapsed = collapseVariants(sorted);
  const visible = collapsed.models;
  const health = evaluatePollHealth(configuredPollMs);
  const updatedAt = getLastPollAt();
  return {
    models: withModelLinks(visible),
    winners: computeWinners(visible),
    testedModels: withModelLinks(sorted),
    testedWinners: computeWinners(sorted),
    updatedAt,
    variantAliases: collapsed.variantAliases,
    variantsCollapsed: collapsed.variantsCollapsed,
    health: {
      stale: Boolean(getMeta("aa_error")) || health.stale,
      warning: getMeta("aa_error") || health.warning,
      averageIntervalMs: health.averageIntervalMs,
      ageMs: health.ageMs,
    },
  };
}

export function detectLeaderChanges(newWinners: CategoryWinners): string[] {
  const prev = getMeta("last_winners");
  if (!prev) {
    setMeta("last_winners", JSON.stringify(newWinners));
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(prev);
  } catch {
    setMeta("last_winners", JSON.stringify(newWinners));
    return [];
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    setMeta("last_winners", JSON.stringify(newWinners));
    return [];
  }

  const old = parsed as Partial<Record<keyof CategoryWinners, unknown>>;
  const changes: string[] = [];
  const categories: (keyof CategoryWinners)[] = ["overall", "coding", "math", "price", "speed", "accessibility"];

  for (const cat of categories) {
    if (typeof old[cat] === "string" && old[cat] && newWinners[cat] && old[cat] !== newWinners[cat]) {
      changes.push(`${cat}:${newWinners[cat]}`);
    }
  }

  setMeta("last_winners", JSON.stringify(newWinners));
  return changes;
}

export function modelDisplayRank(models: ModelRecord[], slug: string): number {
  const idx = models.findIndex((m) => m.slug === slug);
  return idx >= 0 ? idx + 1 : -1;
}
