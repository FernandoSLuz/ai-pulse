import { searchThisTurn } from "../src/chat/search-agent.js";
import { exportLinks, importLinks, reviewLinks } from "../src/shared/transfer.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildBatchedAiPickPrompt, readBallot, selectForPeriod, usefulVotes, combinePicks } from "../src/analyst/prompts.js";
import { CAPABILITIES, modelUrl } from "../src/shared/aa.js";
import { parsePage } from "../src/fetchers/artificial-analysis.js";
import { liveCreator, liveModels } from "../src/shared/measurements.js";
import { parseLive, loadLive, liveStamp, REVIEWED_SUITE } from "../src/shared/livebench.js";
import { parseSwe } from "../src/shared/boards.js";
import { defaults, includedProfiles, LABS, library, RECOMMENDATIONS, saveProfile, updatePreferences, validateSources } from "../src/shared/curation.js";
import { NETWORKS, parseProfile, playerFor, readBluesky, blueskyRequest } from "../src/shared/social.js";
import { normalizeUrl, storyKey, webUrl } from "../src/shared/urls.js";
import { dedupeByCredibility, storyFrom } from "../src/shared/news.js";
import { MODELS, recommend } from "../src/shared/models.js";
import { readLimitedText } from "../src/fetchers/limited.js";
import { runtimeSpec } from "../src/local-ai/catalog.js";

const at = new Date().toISOString();
const families = ["claude-", "gpt-", "gemini-", "deepseek-", "qwen4-", "glm-", "grok-", "inkling-", "kimi-", "muse-", "minimax-", "mistral-", "nemotron-", "mimo-", "step-", "ergo-", "smaug-nemotron-"];
assert.equal(new Set(families.map(family=>liveCreator(family+"test"))).size,LABS.length);
for (const family of families) {
  const creator = liveCreator(family + "test");
  assert.equal(LABS.filter(lab => lab.match.includes(creator)).length, 1, creator);
}
assert.equal(liveCreator("invented-gpt-3"), "Unmapped");
const sample = {
  id:"id-a", name:"Blue (High)", model_creator:{name:"Lab"}, slug:"blue",
  pricing:{price_1m_input_tokens:0,price_1m_output_tokens:4},
  evaluations:{artificial_analysis_intelligence_index:72,artificial_analysis_engineering_index:72.2,
    artificial_analysis_coding_index:null,artificial_analysis_legal_index:0,unverified:56},
};
const page = {intelligence_index_version:5,pagination:{page:1,page_size:10,total_pages:1,has_more:false},
  data:[sample,{...sample,id:"id-b",pricing:{}},{...sample,id:"id-old",deprecated:true},{...sample,id:"id-unknown",evaluations:{}}]};
const aa = parsePage(page,1,at).models;
assert.deepEqual(aa.map(m=>m.slug),["blue~id-a","blue~id-b"]);
assert.equal(modelUrl(aa[0].slug),"https://artificialanalysis.ai/models/blue");
assert.equal(aa[0].indexVersion,"AA v5");
assert.equal(aa[0].priceBlended,1);
assert.equal(aa[1].priceBlended,null);
assert.deepEqual(aa[0].evaluations,{legal:0,engineering:72.2});
assert.equal(new Set(CAPABILITIES.map(c => c.key)).size,CAPABILITIES.length);
for(const invalid of [{...page,data:[{...sample,slug:"../x"}]},{...page,intelligence_index_version:null},
  {...page,data:[{...sample,pricing:{price_1m_input_tokens:false}}]}, {...page,pagination:null}]) {
  assert.throws(()=>parsePage(invalid,1,at));
}
assert.equal(aa[0].license,null);

const metadata = JSON.stringify({Agent:["tool"],Math:["a","b"],_overall_weights:{Agent:2}});
const csv = 'model,tool,a,b\r\n"Blue, Max",0,100,80\r\nRed,20,30,\r\nNoData,,,\r\n';
const scores = parseLive(csv,metadata,REVIEWED_SUITE);
assert.deepEqual(scores.rows.map(r=>r.score), [30,20,null]);
assert.equal(scores.rows[0].name,"Blue, Max");
assert.match(scores.rows[1].warning!,/1\/2/);
for (const bad of [
  {X:["tool"],_overall_weights:{X:-1}}, {X:["tool"],_overall_weights:{Y:1}},
  {X:["tool","tool"]},{X:["tool"],Y:["tool"]},{constructor:["tool"]},{X:["model"]},{X:["tool"],_overall_weights:null},
  {X:["absent"]},{X:["tool"],_overall_weights:{X:"2"}},{X:null},
]) assert.throws(()=>parseLive(csv, JSON.stringify(bad), REVIEWED_SUITE));
for (const value of ["0x10","-1","101","nan","22%"]) {
  const bad = parseLive(csv.replace("100",value),metadata,REVIEWED_SUITE).rows[0];
  assert.equal(bad.score,null);
  assert.match(bad.warning!,/Invalid source/);
}
assert.throws(()=>parseLive(csv+"Red,0,0,0",metadata,REVIEWED_SUITE));
assert.throws(()=>parseLive(csv+'"unclosed',metadata,REVIEWED_SUITE));
assert.equal(liveStamp('["20260101","20261106"]'),REVIEWED_SUITE);
assert.throws(()=>liveStamp('["20261106","20260231"]'));
assert.throws(()=>liveStamp('["20261106"];["20261106"]'));
assert.throws(()=>liveStamp('["20261106","20991231"]'));
const stale = await loadLive(async url => {
  assert.ok(url.startsWith("https://livebench.ai/"));
  if (url.endsWith("table.csv")) return csv;
  if (url.endsWith(".json")) return metadata;
  return '<script src="https://invalid.example/static/js/main.abcd00.js"></script>';
});
assert.ok(stale.stale && stale.error);
const complete=liveModels(stale);
assert.equal(complete.length,1,"partial rows do not qualify for the model ranking");
assert.equal(complete[0].intelligence,30);
assert.equal(complete[0].evaluations!.Agent,0);
assert.equal(complete[0].priceInput,null);
assert.equal(complete[0].creator,"Unmapped");
assert.equal(parseLive(csv.replace("Red,20,30,", "Red,20,30,n/a"),metadata,REVIEWED_SUITE).rows[1].score,20);
assert.equal(stale.sourceVersion,"2026-11-06");
const archive = parseSwe(JSON.stringify({leaderboards:[
  {name:"Test", results:[{resolved:100}]},
  {name:"Verified",results:[{resolved:0,site:"javascript:fake()"},{resolved:101}]},
]}));
assert.equal(archive.rows.length,1);
assert.equal(archive.rows[0].score,0);
assert.equal(archive.rows[0].url,"https://www.swebench.com/");

const sources = validateSources(JSON.parse(readFileSync(new URL("../config/sources.json",import.meta.url),"utf8")));
const included = includedProfiles(sources);
assert.ok(sources.feeds.length >= 15 && included.length >= 10);
assert.throws(()=>validateSources({...sources,feeds:sources.feeds.concat(sources.feeds[0])}));
assert.throws(()=>validateSources({...sources,feeds:[{source:"bad",url:"file:///x",tier:1}]}));
assert.equal(new Set(RECOMMENDATIONS.map(r=>parseProfile(r.url).id)).size,RECOMMENDATIONS.length);
assert.ok(RECOMMENDATIONS.every(r=>r.reason.trim() && r.language && (!r.evidence || webUrl(r.evidence))));
assert.ok(LABS.every(l=>webUrl(l.url) && l.match.length && l.focus));
for (const bad of ["http://x.com/test","file:///x","data:hi","javascript:alert(1)","https://x.com:8790/a",
  "https://127.1/","https://2130706433/","https://[::1]/","https://x.local/","https://x.internal/",
  "https://username@x.com/user","https://x.com\\@bad.example/path","https://x.com/user\nname"]) {
  assert.equal(webUrl(bad),null,bad);
  assert.throws(()=>parseProfile(bad));
}
for (const bad of ["https://x.com.evil.org/u","https://www.youtube.com/@a/../@b","https://x.com/a%2Fb",
  "https://x.com/login","https://instagram.com/explore","https://www.tiktok.com/@foo/video/abc",
  "https://youtu.be/short","https://bsky.app/profile/notadomain","@yo<script>"]) assert.throws(()=>parseProfile(bad));
assert.throws(()=>parseProfile("@abc","constructor"));
const handles = {youtube:"@aiblog",x:"@aiblog",instagram:"@aiblog",tiktok:"@aiblog",threads:"@aiblog",
  linkedin:"@aiblog",github:"@aiblog",bluesky:"@aiblog.example"};
for (const network of Object.keys(NETWORKS)) {
  const account = parseProfile(handles[network as keyof typeof handles],network);
  assert.equal(parseProfile(account.url).id,account.id);
  assert.equal(playerFor(account),null);
  assert.equal(account.feed,null);
}
const video = parseProfile("https://youtu.be/x3_A1bC-000?si=secret");
assert.equal(playerFor(video),"https://www.youtube-nocookie.com/embed/x3_A1bC-000?autoplay=0&playsinline=1");
assert.ok(!video.url.includes("secret"));
assert.equal(parseProfile("youtube.com/shorts/x3_A1bC-000").id,video.id);
assert.match(playerFor(parseProfile("https://tiktok.com/@blog/video/123456789012"))!,/^https:\/\/www\.tiktok\.com\/player\/v1\/123456789012\?autoplay=0$/);
for (const url of ["https://x.com/blog/status/123","https://instagram.com/p/ab_123",
  "https://threads.net/@blog/post/A13","https://bsky.app/profile/blog.example/post/3abcdef123456"]) {
  const p = parseProfile(url);
  assert.equal(p.type,"post");
  assert.equal(playerFor(p),null);
  assert.equal(p.feed,null);
}
const person = parseProfile("https://linkedin.com/in/creator");
const company = parseProfile("https://linkedin.com/company/creator");
let prefs = saveProfile(defaults(),included,person);
prefs = saveProfile(prefs,included,company);
assert.equal(prefs.custom.length,2);
assert.throws(()=>saveProfile(prefs,included,person));
const edit = (action:Parameters<typeof updatePreferences>[1], id="") => {
  prefs=updatePreferences(prefs,action,id,sources,included);
};
edit("mute",person.id);
assert.ok(library(included,prefs).find(p=>p.id===person.id)?.muted);
edit("enable",person.id);
assert.ok(!library(included,prefs).find(p=>p.id===person.id)?.muted);
edit("remove",person.id);
edit("remove",included[0].id);
const bookmark = saveProfile(prefs,included,parseProfile(included[0].url));
assert.equal(library(included,bookmark).find(p=>p.id === included[0].id)?.feed,null);
assert.equal(library(included,prefs).length,included.length);
edit("restore");
assert.equal(library(included,prefs).length,included.length+1);
edit("feedOff",sources.feeds[0].source);
edit("labOff",LABS[0].name);
edit("pause");
assert.deepEqual(prefs.mutedFeeds,[sources.feeds[0].source]);
assert.ok(!prefs.labs.includes(LABS[0].name) && !prefs.automatic);
assert.throws(()=>edit("mute","unknown"));
assert.throws(()=>edit("feedOn","unknown"));
assert.throws(()=>edit("labOn","unknown"));
const author = parseProfile("@aiblog.example","bluesky");
assert.equal(blueskyRequest(author.handle),"https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=aiblog.example&limit=15&filter=posts_no_replies");
const post = {author:{handle:"aiblog.example"},uri:"at://did:plc:sample/app.bsky.feed.post/3abcdef123456",
  record:{text:"<script>untrusted</script>",createdAt:at}};
const feed = JSON.stringify({feed:[{post},{post,reason:{}},{post:{...post,author:{handle:"other.example"}}},
  {post:{...post,record:{text:"future",createdAt:"2100-01-01"}}}]});
assert.equal(readBluesky(author,feed).length,1);
assert.throws(()=>readBluesky(author,"{}"));
assert.equal(normalizeUrl("https://lab.example/a?utm_source=y&article=42#start"),"https://lab.example/a?article=42");
assert.equal(storyKey("https://www.lab.example/a/?b=1&a=2"),storyKey("https://lab.example/a?a=2&b=1"));
const story = { title:"OpenAI launches GPT 6.1 for code",summary:"<script>fake</script>OpenAI launch",
  date:at,link:"https://lab.example/1?gclid=x" };
const clean = storyFrom(story,"Publisher",1)!;
assert.equal(clean.summary,"OpenAI launch");
for (const patch of [{date:"?"},{date:"2100-01-01"},{date:"2010-01-01"},{link:"javascript:fake()"}])
  assert.equal(storyFrom({...story,...patch},"X",2),null);
const variants = ["OpenAI launches GPT 6.1 for code - Example News","OpenAI launches GPT 6.2 for code",
  "OpenAI launches GPT 6.1 mini for code","OpenAI does not launch GPT 6.1 for code"];
const merged = dedupeByCredibility([...variants.map((title,i)=>({...clean,link:"https://press.example/"+i,title,
  id:String(i),tier:2,source:"AI (press)"})),clean,{...clean,link:clean.link+"?utm_source=1"}]);
assert.equal(merged.length,4);
assert.ok(merged.some(n=>n.source==="Publisher"));
assert.equal(await readLimitedText(new Response("Olá"),4),"Olá");
await assert.rejects(readLimitedText(new Response("Olá"),3),/size/);
const stories = Array.from({length:24},(_,i)=>({id:"n"+i,title:"Story "+i,source:"Lab",score:50}));
const windows = {hour:stories.slice(0,1),today:stories.slice(0,3),week:stories.slice(0,8),month:stories};
const ballot = buildBatchedAiPickPrompt(windows);
assert.equal(ballot.ids.length,20);
const valid=Object.fromEntries(ballot.ids.map(id=>[id,["n1","n4","n18"].includes(id) ? "release" : "other"]));
const voted=readBallot(valid,ballot)!;
assert.deepEqual(Object.values(windows).map(group=>selectForPeriod(group,voted).map(n=>n.id)),[[],["n1"],["n1","n4"],["n1","n4","n18"]]);
for (const bad of [null,[],{n1:true},{...valid,n0:"false"},{...valid,n0:true},{...valid,rogue:true}]) assert.equal(readBallot(bad,ballot),null);
const shortList = buildBatchedAiPickPrompt(windows,4);
assert.deepEqual(shortList.ids, ["n0","n1","n2","n3"]);
assert.equal(shortList.categorical,false);
const small = buildBatchedAiPickPrompt({ hour: stories.slice(0,2) });
assert.equal(readBallot({n0:"release", n1:false}, small), null);
assert.deepEqual([...(readBallot({n0:false,n1:true}, small) ?? [])], ["n1"]);
assert.equal(usefulVotes(new Set(), ballot), null);
assert.equal(usefulVotes(new Set(ballot.ids), ballot), null);
assert.equal(usefulVotes(voted, ballot), voted);
const important = {...clean, id:"signal", category:"releases" as const, relevanceScore:1};
const lists = [important,{...important, id:"selected"}];
assert.deepEqual(combinePicks(lists,null).map(p=>p.id), ["signal","selected"]);
const combined = combinePicks(lists,new Set(["selected"]));
assert.deepEqual(combined.map(p=>p.id), ["selected","signal"]);
assert.match(combined[0].reason,/local model/);
assert.doesNotMatch(combined[1].reason,/local model/);
const pack = exportLinks([{...person,muted:true},company,{...included[0],feed:"youtube"}]);
assert.equal(JSON.parse(pack).length,2);
assert.ok(!pack.includes("muted") && !pack.includes("channelId"));
const imported = importLinks(pack,[],[],defaults());
assert.equal(imported.custom.length,2);
assert.ok(imported.custom.every(p=>p.feed===null));
assert.equal(reviewLinks(pack,[],imported.custom).duplicates,2);
assert.throws(()=>importLinks(company.url+"\njavascript:attack()",[],[],defaults()));
assert.throws(()=>reviewLinks(JSON.stringify([{url:person.url,kind:"creator",feed:"youtube"}]),[],[]));
assert.throws(()=>reviewLinks("x".repeat(48001),[],[]));
const gib=1024**3;
assert.equal(recommend(3*gib),null);
assert.equal(recommend(16*gib,gib),null);
assert.equal(recommend(4*gib,2*gib),"compact");
assert.equal(recommend(8*gib,3*gib),"standard");
for (const model of Object.values(MODELS)) {
  assert.match(model.sha256,/^[0-9a-f]{64}$/);
  assert.match(model.revision,/^[0-9a-f]{40}$/);
  assert.ok(model.sizeBytes>0 && webUrl(model.source) && model.license);
}
for (const platform of ["darwin","linux","win32"] as const) for (const arch of ["x64","arm64"]) {
  const spec=runtimeSpec(platform,arch)!;
  assert.match(spec.sha256,/^[0-9a-f]{64}$/);
  assert.ok(webUrl(spec.url) && spec.url.includes(spec.version));
}
assert.equal(runtimeSpec("linux","ia32"),null);
const actualFetch = globalThis.fetch;
const requests: string[] = [];
try {
  globalThis.fetch = async (url, opts) => {
    assert.equal(String(url),"https://api.tavily.com/search");
    assert.equal(opts?.redirect,"error");
    assert.equal(opts?.credentials,"omit");
    const payload=String(opts?.body);
    requests.push(payload);
    if (requests.length>1) return new Response("Sensitive error text",{status:500});
    return Response.json({results:[
      {url:"https://press.example/story",title:"Launch",content:"News"},
      {url:"https://press.example/story",title:"Duplicate"},
      {url:"javascript:danger()"}, {url:"http://127.0.0.1/"}, {url:"file:///private"},
    ]});
  };
  const messages = [
    {role:"user" as const, content:"Private context"},
    {role:"user" as const, content:"Não pesquise na web"},
  ];
  const env={tavilyKey:"fixture"};
  for (const option of [false,undefined,1,"true"]) assert.equal(await searchThisTurn(option,messages,env),null);
  await assert.rejects(searchThisTurn(true,messages,{}),/not configured/);
  assert.equal(requests.length,0);
  messages[1].content = "Public query";
  const results=await searchThisTurn(true,messages,env);
  assert.deepEqual(results,[{title:"Launch",url:"https://press.example/story",snippet:"News"}]);
  assert.equal(JSON.parse(requests[0]).query,"Public query");
  assert.doesNotMatch(requests[0],/Private context|fixture/);
  await assert.rejects(searchThisTurn(true,messages,env),{message:"Tavily search failed. Check the connection and account settings."});
} finally { globalThis.fetch=actualFetch; }
console.log("Curation, evaluation boundaries, sources, network adapters and CPU profiles OK");
