import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { CategoryWinners, ModelRecord } from "../src/types.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-pulse-rankings-"));
process.env.AI_PULSE_DATA_DIR = dir;

function makeModel(overrides: Partial<ModelRecord>): ModelRecord {
  return {
    slug: "model",
    name: "Model",
    creator: "Vendor",
    intelligence: 70,
    evaluations: {},
    coding: 0,
    math: 0,
    priceInput: null,
    priceOutput: null,
    priceBlended: null,
    speed: 0,
    latency: 0,
    accessibility: "Proprietary",
    accessibilityScore: 1,
    fetchedAt: "2026-12-26T12:00:00.000Z",
    ...overrides,
  };
}

try {
  const db = await import("../src/db.js");
  const { buildRankingsSnapshot, computeBlendedPrice, computeWinners, detectLeaderChanges, modelDisplayRank } =
    await import("../src/rankings.js");

  // computeBlendedPrice uses 75% input + 25% output.
  assert.equal(computeBlendedPrice(4, 12), 6);

  // computeWinners handles ties, invalid/missing values, negative values, and price zero.
  const winners = computeWinners([
    makeModel({ slug: "bad-nan", name: "Bad NaN", intelligence: Number.NaN, math: Number.POSITIVE_INFINITY, speed: -5, priceBlended: -1 }),
    makeModel({ slug: "alpha", name: "Alpha", intelligence: 80, math: 60, speed: 100, priceBlended: 0, accessibilityScore: 2 }),
    makeModel({ slug: "beta", name: "Beta", intelligence: 80, math: 50, speed: 100, priceBlended: 1, accessibilityScore: 1 }),
  ]);
  assert.equal(winners.overall, "alpha");
  assert.equal(winners.math, "alpha");
  assert.equal(winners.speed, "alpha");
  assert.equal(winners.price, "alpha");
  assert.equal(winners.accessibility, "alpha");

  // buildRankingsSnapshot sorts finite scores deterministically before non-finite ones.
  const snapshot = buildRankingsSnapshot([
    makeModel({ slug: "nan-a", name: "NaN A", intelligence: Number.NaN }),
    makeModel({ slug: "low", name: "Low", intelligence: 50 }),
    makeModel({ slug: "inf", name: "Inf", intelligence: Number.POSITIVE_INFINITY }),
    makeModel({ slug: "high", name: "High", intelligence: 90 }),
  ]);
  assert.deepEqual(
    snapshot.models.slice(0, 2).map((m) => m.slug),
    ["high", "low"],
  );
  assert.equal(modelDisplayRank(snapshot.models, "high"), 1);
  assert.equal(modelDisplayRank(snapshot.models, "low"), 2);
  assert.equal(modelDisplayRank(snapshot.models, "missing"), -1);

  // detectLeaderChanges recovers cleanly from corrupted metadata and detects valid changes.
  const baseline: CategoryWinners = {
    overall: "alpha",
    coding: "alpha",
    math: "alpha",
    price: "alpha",
    speed: "alpha",
    accessibility: "alpha",
  };
  for (const bad of ["{not-json", "null", "[1,2]", "42", JSON.stringify({ overall: 123 })]) {
    db.setMeta("last_winners", bad);
    assert.deepEqual(detectLeaderChanges(baseline), []);
    assert.deepEqual(JSON.parse(db.getMeta("last_winners") ?? "{}"), baseline);
  }

  const next: CategoryWinners = { ...baseline, overall: "beta", math: "" };
  assert.deepEqual(detectLeaderChanges(next), ["overall:beta"]);
  assert.deepEqual(detectLeaderChanges(next), []);

  console.log("rankings-smoke: ok");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
