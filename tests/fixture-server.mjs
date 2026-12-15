// Only for a child process created by browser-smoke.mjs. Never read personal settings.
import {resolve, basename} from "node:path";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {tmpdir} from "node:os";
const dir = process.env.AI_PULSE_DATA_DIR;
assert(dir && resolve(dir).startsWith(resolve(tmpdir())) && basename(dir).startsWith("pulse-ui-"));
const db = await import("../packages/server/dist/db.js");
const {defaults} = await import("../packages/server/dist/shared/curation.js");
const {parsePage} = await import("../packages/server/dist/fetchers/artificial-analysis.js");
const {storyFrom} = await import("../packages/server/dist/shared/news.js");
const {recordSuccessfulPoll} = await import("../packages/server/dist/poll-health.js");
const now = new Date().toISOString();
const row = (id, name, lab, score, code, price) => ({
  id, name, model_creator:{name:lab}, slug:"release-"+id,
  evaluations:{artificial_analysis_intelligence_index:score,artificial_analysis_coding_index:code},
  pricing:{price_1m_input_tokens:price,price_1m_output_tokens:price},
});
const rows = [row("a","Blue (High)","OpenAI",72,40,null),row("b","Green","Anthropic",68,95,0),
  row("c","Red","Qwen",66,0,1),row("d","No code","Meta",60,null,2)];
const fixture={intelligence_index_version:5,pagination:{page:1,page_size:10,total_pages:1,has_more:false},data:rows};
process.env.AA_API_KEY="fixture";
db.setMeta("library_v1",JSON.stringify({...defaults(),automatic:false}));
db.upsertModels(parsePage(fixture,1,now).models);
recordSuccessfulPoll();
db.saveMyStack({entries:[{id:"e_retired",modelSlug:"legacy-max",modelName:"Archived Max",areas:["coding"],providers:["Cursor"],role:"primary"}]});
db.upsertNews(["OpenAI", "Google AI", "Microsoft Brasil"].map((source,i)=>storyFrom({
  title:i===2 ? "Microsoft anuncia lançamento de IA" : i ? "Gemini research release from the lab" : "OpenAI announces an AI benchmark",
  link:"https://news.example.org/article"+i, date:now, summary:"Safe summary",
},source,1)));
const fixtureUrls = JSON.parse(readFileSync(new URL("../packages/server/config/sources.json",import.meta.url))).feeds.map(f=>f.url);
const post = {author:{handle:"pulse.example"},uri:"at://did:plc:id/app.bsky.feed.post/3abcdef123456",
  record:{createdAt:now,text:'<img src=x onerror="window.__injected=true"> & ACME'}};
let blueskyCount=0;
globalThis.fetch = async (target) => {
  const url = String(target);
  if (url.startsWith("https://public.api.bsky.app/") && url.includes("actor=pulse.example&")) {
    assert.equal(++blueskyCount,1,"The verified feed is reused on Follow");
    return Response.json({feed:[{post}]});
  }
  if (url.startsWith("https://public.api.bsky.app/") || fixtureUrls.includes(url)) return new Response("",{status:429});
  if (url.startsWith("https://artificialanalysis.ai/")) return new Response(fixture);
  if (url==="https://livebench.ai/") return new Response('<script src="/static/js/main.123abcd.js"></script>');
  if (url==="https://livebench.ai/static/js/main.123abcd.js") return new Response('["20261106"]');
  if (url==="https://livebench.ai/data/20261106/categories.json") return Response.json({Agent:["A"],Coding:["B"],_overall_weights:{Agent:2}});
  if (url==="https://livebench.ai/data/20261106/table.csv") return new Response("model,A,B\nBlue,0,90\nGreen,80,40");
  if (url.endsWith("/data/leaderboards.json")) return Response.json({leaderboards:[{name:"Verified",results:[{name:"Test harness",resolved:78}]}]});
  throw new Error("Unexpected outbound request in test");
};
await import("../packages/server/dist/index.js");
