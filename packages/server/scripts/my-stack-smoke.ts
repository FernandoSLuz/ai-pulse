import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ModelRecord, MyStackProfile } from "../src/types.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-pulse-my-stack-"));
process.env.AI_PULSE_DATA_DIR = dir;

function makeModel(overrides: Partial<ModelRecord>): ModelRecord {
  return {
    slug: "model",
    name: "Model",
    creator: "Vendor",
    indexVersion: "AA v5",
    intelligence: 70,
    evaluations: { coding: 70, Coding: 70, Reasoning: 70 },
    coding: 70,
    math: 0,
    priceInput: 2,
    priceOutput: 6,
    priceBlended: 3,
    speed: 50,
    latency: 1,
    accessibility: "Proprietary",
    accessibilityScore: 1,
    fetchedAt: "2026-12-25T12:00:00.000Z",
    ...overrides,
  };
}

try {
  const db = await import("../src/db.js");
  const { comparison, entryScore, findRoleGaps, updateStackSuggestion } = await import("../src/my-stack.js");

  // Suite-specific metric selectors must not mix LiveBench and AA indices.
  const aaModel = makeModel({ slug: "aa-1", indexVersion: "AA v5", evaluations: { coding: 82 } });
  const lbModel = makeModel({ slug: "livebench~lb-1", indexVersion: "LiveBench 2.0 · v1", evaluations: { Coding: 91, Reasoning: 88 } });
  assert.equal(comparison(["coding"], aaModel).key, "coding");
  assert.equal(comparison(["coding"], lbModel).key, "Coding");
  assert.equal(comparison(["reasoning"], lbModel).key, "Reasoning");
  assert.equal(entryScore(aaModel, ["coding"]), 82);
  assert.equal(entryScore(lbModel, ["coding"]), 91);

  // Same-family variants must not be suggested as role gaps when a variant is already in the stack.
  const demoHigh = makeModel({
    slug: "demo-high",
    name: "Demo (High Effort)",
    intelligence: 90,
    evaluations: { coding: 90 },
    priceBlended: 10,
    accessibility: "Proprietary",
  });
  const demoLow = makeModel({
    slug: "demo-low",
    name: "Demo (Low Effort)",
    intelligence: 89,
    evaluations: { coding: 89 },
    priceBlended: 0,
    accessibility: "Open weights",
  });
  const altBudget = makeModel({
    slug: "alt-budget",
    name: "Alt Budget",
    intelligence: 84,
    evaluations: { coding: 84 },
    priceBlended: 1,
    accessibility: "Open weights",
  });
  const altFreeApi = makeModel({
    slug: "alt-free-api",
    name: "Alt Free API",
    intelligence: 88,
    evaluations: { coding: 88 },
    priceBlended: 0,
    accessibility: "Proprietary",
  });
  const altWeights1 = makeModel({
    slug: "alt-w1",
    name: "Alt Weights One",
    intelligence: 80,
    evaluations: { coding: 80 },
    priceBlended: 0.5,
    accessibility: "Open weights",
  });
  const altWeights2 = makeModel({
    slug: "alt-w2",
    name: "Alt Weights Two",
    intelligence: 78,
    evaluations: { coding: 78 },
    priceBlended: 0.4,
    accessibility: "Open weights",
  });

  const catalog = [demoHigh, demoLow, altBudget, altFreeApi, altWeights1, altWeights2];
  const profile: MyStackProfile = {
    entries: [{ role: "primary", modelSlug: "demo-high", areas: ["coding"] }],
    preferCursorReady: true,
  };

  const gaps = findRoleGaps(catalog, profile);
  const gapSlugs = Object.fromEntries(gaps.map((g) => [g.role, g.modelSlug]));
  assert.notEqual(gapSlugs.secondary, "demo-low", "secondary gap must not reuse the primary's variant family");
  assert.notEqual(gapSlugs.free, "demo-low", "free gap must not reuse the primary's variant family");
  assert.equal(gapSlugs.secondary, "alt-free-api");
  assert.equal(gapSlugs.free, "alt-budget", "free gap prefers published weights when >=3 open-weight models exist");

  // Two filled gaps must also not share a variant family with each other.
  const onlySiblingFree = [
    demoHigh,
    makeModel({ slug: "alt-a-high", name: "Alt Alpha (High Effort)", intelligence: 85, evaluations: { coding: 85 }, priceBlended: 0, accessibility: "Open weights" }),
    makeModel({ slug: "alt-a-low", name: "Alt Alpha (Low Effort)", intelligence: 84, evaluations: { coding: 84 }, priceBlended: 0, accessibility: "Open weights" }),
    makeModel({ slug: "alt-b", name: "Alt Beta", intelligence: 80, evaluations: { coding: 80 }, priceBlended: 0, accessibility: "Open weights" }),
  ];
  const twoGaps = Object.fromEntries(findRoleGaps(onlySiblingFree, profile).map((g) => [g.role, g.modelSlug]));
  assert.equal(twoGaps.secondary, "alt-a-high");
  assert.equal(twoGaps.free, "alt-b", "free gap must not pick another variant of the model chosen for secondary");

  // dismissedRoleGaps suppresses the dismissed role.
  const dismissed = findRoleGaps(catalog, { ...profile, dismissedRoleGaps: ["secondary"] });
  assert.equal(dismissed.some((g) => g.role === "secondary"), false);
  assert.equal(dismissed.some((g) => g.role === "free"), true);

  // updateStackSuggestion respects indexVersion isolation and BETTER_MARGIN (>= 2).
  db.saveMyStack({
    entries: [{ role: "primary", modelSlug: "aa-1", areas: ["coding"] }],
    preferCursorReady: true,
  });
  const noCrossSuite = updateStackSuggestion([
    aaModel,
    lbModel,
    makeModel({ slug: "aa-plus-1", name: "AA Plus One", indexVersion: "AA v5", evaluations: { coding: 83.9 } }),
  ]);
  assert.equal(noCrossSuite.newlySuggested.length, 0, "must not cross indexVersion or recommend below BETTER_MARGIN");

  const withBetter = updateStackSuggestion([
    aaModel,
    lbModel,
    makeModel({ slug: "aa-plus-2", name: "AA Plus Two", indexVersion: "AA v5", evaluations: { coding: 84 } }),
  ]);
  assert.equal(withBetter.newlySuggested.length, 1);
  assert.equal(withBetter.newlySuggested[0].candidate.slug, "aa-plus-2");

  console.log("my-stack smoke regressions: OK");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
