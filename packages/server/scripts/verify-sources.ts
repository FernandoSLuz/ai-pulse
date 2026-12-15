/** Explicit network check. Uses production parsers and a disposable DB, with
 * no API keys, user channels, downloads of weights or installed settings. */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { LABS, RECOMMENDATIONS } from "../src/shared/curation.js";
import { parseProfile, readBluesky, blueskyRequest } from "../src/shared/social.js";
import { liveModels } from "../src/shared/measurements.js";
import { readLimitedText } from "../src/fetchers/limited.js";

const data = await mkdtemp(join(tmpdir(),"pulse-public-"));
process.env.AI_PULSE_DATA_DIR = data;
process.env.AI_PULSE_RESOURCE_DIR = fileURLToPath(new URL("../",import.meta.url));
const { getDb } = await import("../src/db.js");
const { sources, configurationError } = await import("../src/sources.js");
const { fetchAllNews } = await import("../src/fetchers/rss-aggregator.js");
const { resolveYouTubeChannel } = await import("../src/fetchers/youtube-channels.js");
const { getPublicBenchmarks, refreshPublicBenchmarks } = await import("../src/benchmarks/public-sources.js");
let failures = 0;
async function check(name:string, job:()=>Promise<string>) {
  try { console.log("OK",name,await job()); }
  catch (error) { failures++; console.error("FAIL",name,(error as Error).message.slice(0,160)); }
}
try {
  console.log("Checked UTC",new Date().toISOString());
  const config = sources();
  assert(!configurationError() && config.feeds.length);
  const stories = await fetchAllNews();
  for (const h of stories.health.sort((a,b)=>a.source.localeCompare(b.source))) {
    if (h.error) failures++;
    console.log(h.error ? "FAIL" : "OK",h.source,h.count,h.latest,h.error ?? "");
  }
  console.log("News",stories.feedsOk,"available",stories.feedsFailed,"failed",stories.items.length,"unique items");
  const channels = [...config.youtubeChannels, ...config.companyChannels];
  const known = new Set(channels.map(c => c.handle.replace(/^@/,"").toLowerCase()));
  const checks = channels.map(c=>({url:"https://www.youtube.com/@"+c.handle.replace(/^@/,""),id:c.channelId,name:c.name,archive:false}));
  for (const rec of RECOMMENDATIONS) {
    const profile=parseProfile(rec.url);
    if (profile.network==="youtube" && !known.has(profile.handle.slice(1).toLowerCase()))
      checks.push({url:rec.url,id:"",name:rec.name,archive:Boolean(rec.archive)});
    if (profile.network==="bluesky") await check(rec.name,async()=>{
      const res=await fetch(blueskyRequest(profile.handle),{signal:AbortSignal.timeout(15000),redirect:"error"});
      if(!res.ok) throw new Error("HTTP "+res.status);
      const posts=readBluesky(profile,await readLimitedText(res,2*1024*1024));
      assert(posts.length,"No recent posts");
      return posts.length+" posts "+posts[0].publishedAt;
    });
  }
  for (let i=0;i<checks.length;i+=2) await Promise.all(checks.slice(i,i+2).map(ch=>check(ch.name,async()=>{
    try {
      const found = await resolveYouTubeChannel(ch.url,"creator");
      if (ch.id) assert.equal(found.channelId,ch.id,"Channel ID changed");
      assert(found.initialVideos.length,"No recent videos");
      return [found.channelId,found.initialVideos[0].publishedAt,ch.archive?"check archive label":""].join(" ");
    } catch(e) {
      if (ch.archive && /last 90 days/.test((e as Error).message)) return "archive · no current uploads";
      throw e;
    }
  })));
  await refreshPublicBenchmarks();
  for (const board of getPublicBenchmarks().boards) await check(board.id,async()=>{
    if (board.error || board.stale || !board.rows.length) throw new Error(board.error || "No fresh results");
    if (board.id === "livebench") {
      const models=liveModels(board);
      const coverage=Object.fromEntries(board.columns.map(c=>[c.key,models.filter(m=>Number.isFinite(m.evaluations?.[c.key])).length]));
      const labs=LABS.map(l=>[l.name,models.filter(m=>l.match.includes(m.creator)).length]);
      console.log("Coverage",JSON.stringify(coverage),"Labs",JSON.stringify(labs));
      assert(Object.values(coverage).every(n=>n>0),"Missing suite scores");
    }
    return board.rows.length+" entries "+(board.sourceVersion || board.sourceUpdatedAt);
  });
  console.log("Failures",failures);
  if (failures) process.exitCode = 1;
} finally {
  getDb().close();
  await rm(data,{recursive:true,force:true,maxRetries:3});
}
