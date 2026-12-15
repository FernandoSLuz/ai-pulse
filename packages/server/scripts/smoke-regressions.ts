import assert from "node:assert/strict";
import { collapseVariants } from "../src/collapse-variants.js";
import { enrichAccessibility } from "../src/fetchers/huggingface-access.js";
import { computeWinners } from "../src/rankings.js";
import { fetchArtificialAnalysisModels } from "../src/fetchers/artificial-analysis.js";
import type { ModelRecord } from "../src/types.js";

function model(overrides: Partial<ModelRecord> = {}): ModelRecord {
  return {
    slug: "example", name: "Example", creator: "Unknown", intelligence: 50, coding: 0, math: 0,
    priceInput: null, priceOutput: null, priceBlended: null, speed: 0, latency: 0,
    accessibility: "Unknown", accessibilityScore: 0, fetchedAt: "2026-10-07T00:00:00.000Z",
    ...overrides,
  };
}

// Effort variants collapse for presentation, while SQLite/source slugs remain distinct.
const variants = collapseVariants([
  model({ slug: "demo-high", name: "Demo (High Effort)", intelligence: 80 }),
  model({ slug: "demo-low", name: "Demo (Low Effort)", intelligence: 79 }),
]);
assert.equal(variants.models.length, 1);
assert.equal(variants.models[0].displayName, "Demo (High Effort)", "grouping retains the winning tested configuration");
assert.equal(variants.variantsCollapsed, 1);
assert.equal(Object.keys(variants.variantAliases).length, 1);

const winners = computeWinners([
  model({ slug: "free", priceBlended: 0 }),
  model({ slug: "paid", priceBlended: 1 }),
]);
assert.equal(winners.price, "free", "published free price zero is a valid winner");

// One complete API snapshot, with no public-site extraction or paid fallback.
const oldAaFetch = globalThis.fetch;
try {
  let calls = 0;
  const page = (n:number) => ({
    tier:"free", intelligence_index_version:5, pagination:{page:n,page_size:1,total_pages:2,has_more:n===1},
    data:[{id:"id-"+n,name:"Family ("+n+")",slug:"family",model_creator:{name:"Vendor"},
      pricing:{price_1m_input_tokens:n===1?0:2,price_1m_output_tokens:n===1?0:null},
      evaluations:{artificial_analysis_intelligence_index:80-n,artificial_analysis_coding_index:n===1?0:null},
      performance:{median_output_tokens_per_second:777},performance_v3:{mean_output_tokens_per_second:50},
    }],
  });
  globalThis.fetch = async (url,opts) => {
    calls++;
    assert.equal(String(url),"https://artificialanalysis.ai/api/v2/language/models/free?page="+calls);
    assert.equal(opts?.redirect,"error");
    return Response.json(page(calls));
  };
  assert.deepEqual(await fetchArtificialAnalysisModels(),[]);
  assert.equal(calls,0);
  const rows = await fetchArtificialAnalysisModels("fixture");
  assert.equal(calls,2);
  assert.deepEqual(rows.map(m=>m.slug),["family~id-1","family~id-2"]);
  assert.equal(rows[0].speed,50);
  assert.equal(rows[0].priceBlended,0);
  assert.equal(rows[1].priceBlended,null);
  assert.deepEqual(rows.map(m=>m.evaluations),[{coding:0},{}]);
  for (const mode of ["broken","duplicate","version","size"]) {
    calls=0;
    globalThis.fetch = async () => {
      const data=page(++calls);
      if(calls===2) {
        if(mode==="broken") return new Response("bad");
        if(mode==="duplicate") data.data[0].id="id-1";
        if(mode==="version") data.intelligence_index_version=6;
        if(mode==="size") data.pagination.page_size=2;
      }
      return Response.json(data);
    };
    await assert.rejects(fetchArtificialAnalysisModels("fixture"));
  }
  for (const status of [401,403,429,503]) {
    calls=0;
    globalThis.fetch = async () => { calls++; return new Response("",{status}); };
    await assert.rejects(fetchArtificialAnalysisModels("fixture"),new RegExp(String(status)));
    assert.equal(calls,1);
  }
} finally { globalThis.fetch=oldAaFetch; }

// An arbitrary third-party Apache repository is not provenance.
const oldFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL) => {
  if (String(input).includes("api/models?")) return new Response(JSON.stringify([{ id: "org/example", pipeline_tag: "text-generation" }]));
  return new Response(JSON.stringify({ id: "org/example", cardData: { license: "apache-2.0" }, gated: false }));
}) as typeof fetch;
const noLicense = model({ slug: "example", creator: "Unknown" });
await enrichAccessibility([noLicense], 1);
assert.equal(noLicense.accessibility, "Unknown");
assert.equal(noLicense.license, undefined);
// A verified publisher with a restrictive/custom license is still weights,
// while the license remains visible evidence.
globalThis.fetch = (async (input: string | URL) => {
  if (String(input).includes("api/models?")) return new Response(JSON.stringify([{ id: "meta-llama/llama-3-8b", pipeline_tag: "text-generation" }]));
  return new Response(JSON.stringify({ id: "meta-llama/llama-3-8b", cardData: { license: "llama3.1" }, gated: false }));
}) as typeof fetch;
const restricted = model({ slug: "llama-3-8b", creator: "Meta" });
await enrichAccessibility([restricted], 1);
assert.equal(restricted.accessibility, "Open weights");
assert.equal(restricted.license, "llama3.1");
globalThis.fetch = (async (input: string | URL) => {
  if (String(input).includes("api/models?")) return new Response(JSON.stringify([{ id: "meta-llama/llama-3-8b", pipeline_tag: "text-generation" }]));
  return new Response(JSON.stringify({ id: "meta-llama/llama-3-8b", cardData: { license: "not a license" }, gated: false }));
}) as typeof fetch;
const malformed = model({ slug: "llama-3-8b", creator: "Meta" });
await enrichAccessibility([malformed], 1);
assert.equal(malformed.license, null);
globalThis.fetch = (async (input: string | URL) => {
  if (String(input).includes("api/models?")) return new Response(JSON.stringify([{ id: "google/gemma-3-1b-it", pipeline_tag: "text-generation" }]));
  return new Response(JSON.stringify({ id: "google/gemma-3-1b-it", cardData: { license: "gemma" }, gated: false }));
}) as typeof fetch;
const nearVariant = model({ slug: "gemma-3-1b", creator: "Google" });
await enrichAccessibility([nearVariant], 1);
assert.equal(nearVariant.accessibility, "Unknown", "near-variant repo must not prove provenance");
globalThis.fetch = oldFetch;

console.log("benchmark smoke regressions: OK");
