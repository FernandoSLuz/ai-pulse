import type { ModelRecord, CategoryWinners } from "../types.js";

export function computeWinners(models: ModelRecord[]): CategoryWinners {
  if (models.length === 0) {
    return { overall: "", coding: "", math: "", price: "", speed: "", accessibility: "" };
  }

  // A missing score cannot win. A reported zero is valid.
  const topBy = (score: (m: ModelRecord) => number | null, dir: "desc" | "asc" = "desc", allowZero = false): string => {
    let best: ModelRecord | null = null;
    for (const m of models) {
      const value = score(m);
      if (value === null || !Number.isFinite(value) || value < 0 || (value === 0 && !allowZero)) continue;
      if (!best || (dir === "desc" ? value > score(best)! : value < score(best)!)) best = m;
    }
    return best?.slug ?? "";
  };

  return {
    overall: topBy((m) => m.intelligence, "desc", true),
    coding: topBy((m) => m.evaluations?.Coding ?? m.evaluations?.coding ?? (m.coding || null), "desc", true),
    math: topBy((m) => m.math),
    price: topBy((m) => m.priceBlended, "asc", true),
    speed: topBy((m) => m.speed),
    accessibility: topBy((m) => m.accessibilityScore),
  };
}
