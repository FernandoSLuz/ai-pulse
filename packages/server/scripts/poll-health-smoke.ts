import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-pulse-poll-health-"));
process.env.AI_PULSE_DATA_DIR = dir;

try {
  const db = await import("../src/db.js");
  const { evaluatePollHealth, getLastPollAt, recordSuccessfulPoll } = await import("../src/poll-health.js");
  const { buildRankingsSnapshot } = await import("../src/rankings.js");

  const t0 = new Date("2026-12-25T12:00:00.000Z");
  const hour = 3_600_000;

  // Empty state: never stale before the first successful poll.
  const initial = evaluatePollHealth(2 * hour, t0);
  assert.equal(initial.lastPollAt, null);
  assert.equal(initial.ageMs, null);
  assert.equal(initial.averageIntervalMs, null);
  assert.equal(initial.stale, false);
  assert.equal(initial.warning, null);

  // Recent poll within the 1.5x configured floor is fresh; beyond it is stale.
  assert.equal(recordSuccessfulPoll(t0), t0.toISOString());
  assert.equal(getLastPollAt(), t0.toISOString());
  assert.equal(evaluatePollHealth(2 * hour, new Date(t0.getTime() + 2 * hour)).stale, false);
  const boundary = evaluatePollHealth(2 * hour, new Date(t0.getTime() + 4 * hour));
  assert.equal(boundary.stale, false);
  const aged = evaluatePollHealth(2 * hour, new Date(t0.getTime() + 4 * hour + 60_000));
  assert.equal(aged.stale, true);
  assert.match(aged.warning ?? "", /4h 1m ago/);

  // Clock rollback does not record negative gaps; rolling history caps at 12 samples.
  recordSuccessfulPoll(new Date(t0.getTime() - 10_000));
  const afterRollback = JSON.parse(db.getMeta("poll_interval_history_ms") ?? "[]") as number[];
  assert.equal(afterRollback.length, 0);

  let cursor = t0.getTime();
  for (let i = 1; i <= 15; i++) {
    cursor += i * 60_000;
    recordSuccessfulPoll(new Date(cursor));
  }
  const history = JSON.parse(db.getMeta("poll_interval_history_ms") ?? "[]") as number[];
  assert.equal(history.length, 12);
  assert.equal(history[0], 4 * 60_000);
  assert.equal(history[11], 15 * 60_000);

  // Minutes formatting for stale warning when average cadence is short.
  const shortStale = evaluatePollHealth(10 * 60_000, new Date(cursor + 25 * 60_000));
  assert.equal(shortStale.stale, true);
  assert.match(shortStale.warning ?? "", /25m ago/);

  // Corrupted history entries (non-finite / non-positive / wrong types) are ignored.
  db.setMeta("poll_interval_history_ms", JSON.stringify([null, -5, 0, "60000", 1e309, 60_000]));
  const cleanHist = evaluatePollHealth(2 * hour, new Date(cursor + 60_000));
  assert.equal(cleanHist.averageIntervalMs, 60_000);
  assert.equal(Number.isFinite(cleanHist.expectedIntervalMs), true);

  // Invalid configuredPollMs falls back to the 2h default instead of marking a fresh poll stale.
  recordSuccessfulPoll(new Date(cursor + 120_000));
  const freshAt = new Date(cursor + 121_000);
  for (const bad of [0, -5000, Number.NaN, Number.POSITIVE_INFINITY]) {
    const res = evaluatePollHealth(bad, freshAt);
    assert.equal(res.stale, false, `configuredPollMs=${bad} should not mark fresh poll stale`);
    assert.equal(res.staleThresholdMs, 2 * hour * 1.5);
  }
  const prevEnv = process.env.AA_POLL_INTERVAL_MS;
  process.env.AA_POLL_INTERVAL_MS = "-5000";
  // buildRankingsSnapshot uses wall-clock time; keep the recorded timestamp fresh relative to now.
  db.setMeta("last_benchmark_poll_at", new Date().toISOString());
  try {
    const snap = buildRankingsSnapshot([]);
    assert.equal(snap.health.stale, false, "negative AA_POLL_INTERVAL_MS should fall back to default");
  } finally {
    if (prevEnv === undefined) delete process.env.AA_POLL_INTERVAL_MS;
    else process.env.AA_POLL_INTERVAL_MS = prevEnv;
  }

  // Corrupted last_benchmark_poll_at must never yield NaN; mark stale with explicit warning.
  db.setMeta("last_benchmark_poll_at", "not-a-date");
  const badTs = evaluatePollHealth(2 * hour, freshAt);
  assert.equal(badTs.lastPollAt, null);
  assert.equal(badTs.ageMs, null);
  assert.equal(badTs.stale, true);
  assert.equal(badTs.warning, "Benchmarks timestamp is invalid — unable to verify freshness");

  // Recording a new poll after a corrupted timestamp succeeds without inserting NaN into history.
  const validIso = recordSuccessfulPoll(freshAt);
  assert.equal(validIso, freshAt.toISOString());
  const postFixHistory = JSON.parse(db.getMeta("poll_interval_history_ms") ?? "[]") as number[];
  assert.ok(postFixHistory.every((n) => typeof n === "number" && Number.isFinite(n) && n > 0));

  console.log("poll-health smoke regressions: OK");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
