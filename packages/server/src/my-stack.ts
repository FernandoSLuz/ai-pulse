import { liveModel, indexLabel } from "./shared/measurements.js";
import { normalizeVariantKey } from "./collapse-variants.js";
import { clearLatestBriefingUpgrade, getRankedModels, getModelBySlug, getMyStack, saveMyStack, getNotifiedRoleGaps, setNotifiedRoleGaps } from "./db.js";
import type {
  ModelRecord,
  MyStackProfile,
  RoleGapSuggestion,
  StackArea,
  StackEntry,
  StackRole,
  UpgradeCandidate,
} from "./types.js";

const BETTER_MARGIN = 2;
const ALL_ROLES: StackRole[] = ["primary", "secondary", "free"];

// An advertised API price of zero is distinct from inexpensive API usage.
// Published weights allow local use subject to their license and hardware;
// they do not promise a free/unlimited hosted service.
function isFreeOrOpen(model: ModelRecord): boolean {
  return model.priceBlended === 0 || ["Open weights", "Open source", "Gated"].includes(model.accessibility);
}
function hasPublishedWeights(model: ModelRecord): boolean {
  return ["Open weights", "Open source", "Gated"].includes(model.accessibility);
}

/** Prefer published weights when local hosting is requested. */
function preferLocalWeightsPool(models: ModelRecord[], prefer: boolean): ModelRecord[] {
  if (!prefer) return models;
  const free = models.filter(hasPublishedWeights);
  return free.length >= 3 ? free : models;
}

// Scores from different evaluation protocols cannot be added or averaged.
export function comparison(areas: StackArea[], model?: ModelRecord) {
  if (areas.length === 1) {
    if (areas[0] === "coding") return liveModel(model)
      ? { key:"Coding", label:"LiveBench Coding / 100" } : { key:"coding", label:"AA Coding Index" };
    if (areas[0] === "reasoning") return { key:"Reasoning", label:"LiveBench Reasoning / 100" };
  }
  return { key:"", label:indexLabel(model) };
}

export function entryScore(model: ModelRecord, areas: StackArea[]): number {
  const { key } = comparison(areas, model);
  return key ? model.evaluations?.[key] ?? Number.NaN : model.intelligence;
}

function toCandidate(
  model: ModelRecord,
  current: ModelRecord | null,
  areas: StackArea[],
  reason: string,
): UpgradeCandidate {
  return {
    slug: model.slug,
    name: model.name,
    score: entryScore(model, areas),
    intelligenceDelta: current ? model.intelligence - current.intelligence : model.intelligence,
    priceDelta: current && model.priceBlended !== null && current.priceBlended !== null
      ? model.priceBlended - current.priceBlended : 0,
    reason,
  };
}

function recommendForEntry(
  models: ModelRecord[],
  entry: StackEntry,
  preferFreeUnlimited: boolean,
): UpgradeCandidate | null {
  if (!entry.modelSlug) return null;

  const areas = entry.areas?.length ? entry.areas : (["coding"] as StackArea[]);
  const current =
    getModelBySlug(entry.modelSlug) ?? models.find((m) => m.slug === entry.modelSlug) ?? null;
  if (!current) return null;

  const currentScore = entryScore(current, areas);
  if (!Number.isFinite(currentScore)) return null;
  // Free-unlimited preference only shapes the Free role (local / custom endpoint in Cursor).
  let pool =
    entry.role === "free"
      ? preferLocalWeightsPool(models, preferFreeUnlimited)
      : models;
  pool = pool.filter(m => m.indexVersion === current.indexVersion && Number.isFinite(entryScore(m, areas)));
  pool = pool.filter((m) => normalizeVariantKey(m.name) !== normalizeVariantKey(current.name));

  if (entry.role === "free") {
    pool = pool.filter(isFreeOrOpen);
  } else if (entry.role === "secondary") {
    const cap = current.priceBlended !== null && current.priceBlended >= 0 ? current.priceBlended * 0.85 : 5;
    pool = pool.filter((m) => m.priceBlended !== null && m.priceBlended >= 0 && m.priceBlended <= cap);
  }

  pool.sort((a, b) => entryScore(b, areas) - entryScore(a, areas));
  const best = pool[0];
  if (!best) return null;

  const bestScore = entryScore(best, areas);
  if (bestScore < currentScore + BETTER_MARGIN) return null;

  const roleLabel =
    entry.role === "primary" ? "primary" : entry.role === "secondary" ? "budget follow-up" : "free";
  const areaLabel = areas.join("+");
  return toCandidate(
    best,
    current,
    areas,
    `${areaLabel} · ${roleLabel} · ${comparison(areas, current).label} · ${current.name} (${currentScore.toFixed(1)}) → ${best.name} (${bestScore.toFixed(1)})`,
  );
}

function pickSotaForRole(
  models: ModelRecord[],
  role: StackRole,
  areas: StackArea[],
  preferFreeUnlimited: boolean,
  excludeSlugs: Set<string>,
  excludeVariantKeys: Set<string>,
): ModelRecord | null {
  // Only the Free role uses the "wire into Cursor for free" pool.
  let pool =
    role === "free"
      ? preferLocalWeightsPool(models, preferFreeUnlimited)
      : models;
  pool = pool.filter((m) => !excludeSlugs.has(m.slug) && !excludeVariantKeys.has(normalizeVariantKey(m.name)) && Number.isFinite(entryScore(m, areas)));

  if (role === "free") {
    pool = pool.filter(isFreeOrOpen);
  } else if (role === "secondary") {
    // Budget SOTA: strong models under a mid-tier price ceiling
    pool = pool.filter((m) => m.priceBlended !== null && m.priceBlended >= 0 && m.priceBlended <= 5);
  }

  pool.sort((a, b) => entryScore(b, areas) - entryScore(a, areas));
  return pool[0] ?? null;
}

/**
 * For any role the user hasn't configured, suggest the current SOTA for that role.
 * For Free, prefers published weights for local hosting, subject to licensing and hardware.
 */
export function findRoleGaps(
  models: ModelRecord[],
  profile: MyStackProfile,
): RoleGapSuggestion[] {
  const present = new Set(
    profile.entries.filter((e) => e.modelSlug).map((e) => e.role),
  );
  const dismissed = new Set(profile.dismissedRoleGaps ?? []);
  const usedSlugs = new Set(profile.entries.map((e) => e.modelSlug).filter(Boolean));
  const excludeVariantKeys = new Set(
    profile.entries
      .map((e) => e.modelSlug)
      .filter((slug): slug is string => Boolean(slug))
      .map((slug) => models.find((m) => m.slug === slug) ?? getModelBySlug(slug))
      .filter((m): m is ModelRecord => Boolean(m))
      .map((m) => normalizeVariantKey(m.name)),
  );

  // Infer areas from existing stack (default coding)
  const areasFromStack = [
    ...new Set(profile.entries.flatMap((e) => e.areas ?? [])),
  ] as StackArea[];
  const defaultAreas: StackArea[] = areasFromStack.length ? areasFromStack : ["coding"];

  const gaps: RoleGapSuggestion[] = [];
  for (const role of ALL_ROLES) {
    if (present.has(role) || dismissed.has(role)) continue;
    const preferFree = profile.preferCursorReady !== false;
    const pick = pickSotaForRole(models, role, defaultAreas, preferFree, usedSlugs, excludeVariantKeys);
    if (!pick) continue;
    usedSlugs.add(pick.slug);
    excludeVariantKeys.add(normalizeVariantKey(pick.name));

    const isFreeWireable = role === "free" && preferFree && hasPublishedWeights(pick);
    const providers = isFreeWireable ? ["Local hosting (check hardware and license)"] : ["Check provider availability"];
    gaps.push({
      role,
      modelSlug: pick.slug,
      modelName: pick.name,
      areas: defaultAreas,
      providers,
      reason:
        role === "free"
          ? `Free/local option: ${pick.name}. ${hasPublishedWeights(pick) ? "Published weights; check the license and hardware requirements." : "Published API price is $0; provider limits may apply."}`
          : `Missing ${ROLE_LABELS[role]} · ${comparison(defaultAreas, pick).label} · ${pick.name}`,
    });
  }
  return gaps;
}

/** Evaluate entries + missing roles; only suggest when meaningfully better / gap exists. */
export function updateStackSuggestion(models: ModelRecord[]): {
  profile: MyStackProfile;
  newlySuggested: { entry: StackEntry; candidate: UpgradeCandidate }[];
  newRoleGaps: RoleGapSuggestion[];
} {
  const profile = getMyStack();
  const preferCursor = profile.preferCursorReady !== false;
  const newlySuggested: { entry: StackEntry; candidate: UpgradeCandidate }[] = [];
  const prevGaps = new Set(getNotifiedRoleGaps());

  const entries = profile.entries.map((entry) => {
    if (!entry.modelSlug) {
      return { ...entry, suggestedUpgradeSlug: null };
    }
    if (entry.suggestedUpgradeDismissed) {
      return entry;
    }

    const candidate = recommendForEntry(models, entry, preferCursor);
    if (!candidate) {
      return { ...entry, suggestedUpgradeSlug: null };
    }

    const prev = entry.suggestedUpgradeSlug;
    if (prev !== candidate.slug) {
      newlySuggested.push({ entry: { ...entry, suggestedUpgradeSlug: candidate.slug }, candidate });
    }
    return { ...entry, suggestedUpgradeSlug: candidate.slug, suggestedUpgradeDismissed: false };
  });

  // Clear dismissed gaps for roles the user has now added
  const presentRoles = new Set(entries.filter((e) => e.modelSlug).map((e) => e.role));
  const dismissedRoleGaps = (profile.dismissedRoleGaps ?? []).filter((r) => !presentRoles.has(r));

  const saved = saveMyStack({ entries, dismissedRoleGaps });
  const roleGaps = findRoleGaps(models, { ...saved, dismissedRoleGaps });
  const newRoleGaps = roleGaps.filter((g) => !prevGaps.has(`${g.role}:${g.modelSlug}`));
  if (newRoleGaps.length > 0) {
    const next = [...prevGaps, ...newRoleGaps.map((g) => `${g.role}:${g.modelSlug}`)];
    setNotifiedRoleGaps(next);
  }

  return {
    profile: { ...saved, roleGaps },
    newlySuggested,
    newRoleGaps,
  };
}

export function addRoleGapToStack(role: StackRole, models: ModelRecord[]): MyStackProfile {
  const profile = getMyStack();
  const gaps = findRoleGaps(models, profile);
  const gap = gaps.find((g) => g.role === role);
  if (!gap) return { ...profile, roleGaps: gaps };

  const entry: StackEntry = {
    id: `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    modelSlug: gap.modelSlug,
    modelName: gap.modelName,
    role: gap.role,
    areas: gap.areas,
    providers: gap.providers,
    suggestedUpgradeSlug: null,
    suggestedUpgradeDismissed: false,
  };
  const entries = [...profile.entries, entry];
  const dismissedRoleGaps = (profile.dismissedRoleGaps ?? []).filter((r) => r !== role);
  const saved = saveMyStack({ entries, dismissedRoleGaps });
  return { ...saved, roleGaps: findRoleGaps(models, saved) };
}

export function dismissRoleGap(role: StackRole, models: ModelRecord[]): MyStackProfile {
  const profile = getMyStack();
  const dismissedRoleGaps = [...new Set([...(profile.dismissedRoleGaps ?? []), role])];
  const saved = saveMyStack({ dismissedRoleGaps });
  return { ...saved, roleGaps: findRoleGaps(models, saved) };
}

export function applyEntrySuggestion(entryId: string): MyStackProfile {
  const profile = getMyStack();
  const entries = profile.entries.map((e) => {
    if (e.id !== entryId || !e.suggestedUpgradeSlug) return e;
    const model = getModelBySlug(e.suggestedUpgradeSlug);
    return {
      ...e,
      modelSlug: e.suggestedUpgradeSlug,
      modelName: model?.name ?? e.suggestedUpgradeSlug,
      suggestedUpgradeSlug: null,
      suggestedUpgradeDismissed: false,
    };
  });
  clearLatestBriefingUpgrade();
  const saved = saveMyStack({ entries });
  return { ...saved, roleGaps: findRoleGaps(getRankedModels(), saved) };
}

export function dismissEntrySuggestion(entryId: string): MyStackProfile {
  const profile = getMyStack();
  const entries = profile.entries.map((e) =>
    e.id === entryId
      ? { ...e, suggestedUpgradeSlug: null, suggestedUpgradeDismissed: true }
      : e,
  );
  clearLatestBriefingUpgrade();
  const saved = saveMyStack({ entries });
  return { ...saved, roleGaps: findRoleGaps(getRankedModels(), saved) };
}

/** Legacy: apply first pending suggestion (briefing banner). */
export function applyUpgradeSuggestion(): MyStackProfile {
  const profile = getMyStack();
  const pending = profile.entries.find((e) => e.suggestedUpgradeSlug && !e.suggestedUpgradeDismissed);
  if (!pending) {
    clearLatestBriefingUpgrade();
    return profile;
  }
  return applyEntrySuggestion(pending.id);
}

export function dismissUpgradeSuggestion(): MyStackProfile {
  const profile = getMyStack();
  const pending = profile.entries.find((e) => e.suggestedUpgradeSlug && !e.suggestedUpgradeDismissed);
  clearLatestBriefingUpgrade();
  if (!pending) return saveMyStack({ entries: profile.entries });
  return dismissEntrySuggestion(pending.id);
}

/** Analyst helper — upgrades + missing-role SOTA fills. */
export function findUpgradeCandidates(
  models: ModelRecord[],
  profile: MyStackProfile,
): UpgradeCandidate[] {
  const preferCursor = profile.preferCursorReady !== false;
  const out: UpgradeCandidate[] = [];
  for (const entry of profile.entries) {
    if (!entry.modelSlug || entry.suggestedUpgradeDismissed) continue;
    const c = recommendForEntry(models, entry, preferCursor);
    if (c) out.push(c);
  }
  for (const gap of findRoleGaps(models, profile)) {
    out.push({
      slug: gap.modelSlug,
      name: gap.modelName,
      score: 0,
      intelligenceDelta: 0,
      priceDelta: 0,
      reason: gap.reason,
    });
  }
  return out.slice(0, 5);
}

export function createEmptyEntry(): StackEntry {
  return {
    id: `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    modelSlug: "",
    modelName: "",
    role: "primary",
    areas: ["coding"],
    providers: ["Cursor"],
    suggestedUpgradeSlug: null,
    suggestedUpgradeDismissed: false,
  };
}

export const ROLE_LABELS: Record<StackRole, string> = {
  primary: "Primary hard tasks",
  secondary: "Secondary budget hard tasks",
  free: "Free option",
};

export const AREA_LABELS: Record<StackArea, string> = {
  coding: "Coding",
  writing: "Writing",
  reasoning: "Reasoning",
  general: "General",
};
