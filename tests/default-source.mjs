// Exercise the real compiled API, first online then in a fresh offline process.
// --live opts into public network reads. No account, API key or existing DB.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const live = process.argv.includes("--live");
if (process.argv[2] === "--child") {
  const work = process.env.AI_PULSE_DATA_DIR;
  assert(work && resolve(work).startsWith(resolve(tmpdir())) && basename(work).startsWith("pulse-source-"));
  assert(!process.env.AA_API_KEY && process.env.AI_PULSE_RESOURCE_DIR);
  const db = await import("../packages/server/dist/db.js");
  const { sources, writePreferences } = await import("../packages/server/dist/sources.js");
  const { defaults } = await import("../packages/server/dist/shared/curation.js");
  const { SWE_URL } = await import("../packages/server/dist/shared/boards.js");
  const { LIVE_ROOT, REVIEWED_SUITE } = await import("../packages/server/dist/shared/livebench.js");
  const config = sources();
  const enabled = config.feeds.filter(f => ["OpenAI", "Microsoft Brasil"].includes(f.source));
  assert.equal(enabled.length, 2);
  writePreferences({ ...defaults(), automatic:false, mutedFeeds:config.feeds.filter(f => !enabled.includes(f)).map(f => f.source) });
  db.saveNotificationPrefs({news:false,rankings:false,upgrades:false});
  const original = globalThis.fetch;
  const now = new Date().toISOString();
  globalThis.fetch = async (address, init) => {
    const url = String(address);
    const feed = enabled.find(f=>f.url === url);
    if (!feed && url !== SWE_URL && !url.startsWith(LIVE_ROOT)) {
      console.error("UNEXPECTED request");
      throw new Error("Unapproved URL");
    }
    if (process.argv.includes("--offline")) throw new Error("Offline");
    if (live) return original(address, init);
    if (feed) return new Response("<rss version=\"2.0\"><channel><item><title>AI model from "+feed.source+
      "</title><link>https://example.org/"+encodeURIComponent(feed.source)+"</link><pubDate>"+now+"</pubDate></item></channel></rss>");
    if (url === SWE_URL) return Response.json({leaderboards:[{name:"Verified",results:[{name:"Archive only",resolved:95}]}]});
    if (url === LIVE_ROOT) return new Response('<script src="/static/js/main.123abcd.js"></script>');
    if (url === LIVE_ROOT+"static/js/main.123abcd.js") return Response.json([REVIEWED_SUITE]);
    if (url.endsWith("/categories.json")) return Response.json({Agent:["A"],Coding:["B"],_overall_weights:{Agent:2}});
    if (url.endsWith("/table.csv")) return new Response("model,A,B\nglm-test,0,90\ngpt-test,80,40\npartial-test,100,");
    throw new Error("Unknown resource");
  };
  await import("../packages/server/dist/index.js");
} else {
  const work = await mkdtemp(join(tmpdir(),"pulse-source-"));
  const env = Object.fromEntries(["SystemRoot","SYSTEMROOT","PATH","TEMP","TMP","TMPDIR","LANG"]
    .filter(key=>process.env[key]).map(key=>[key,process.env[key]]));
  Object.assign(env,{ HOME:work, USERPROFILE:work, APPDATA:work, XDG_CONFIG_HOME:work, DBUS_SESSION_BUS_ADDRESS:"disabled:",
    AI_PULSE_DATA_DIR:work, AI_PULSE_RESOURCE_DIR:join(root,"packages/server"), AI_PULSE_WEB_DIR:join(root,"packages/web") });
  let saved;
  try {
    for (const offline of [false,true]) {
      const socket = createServer().listen(0, "127.0.0.1");
      await once(socket, "listening");
      const port = socket.address().port;
      const url = "http://127.0.0.1:" + port;
      socket.close();
      await once(socket, "close");
      const args = ["tests/default-source.mjs","--child"];
      if (offline) args.push("--offline");
      else if (live) args.push("--live");
      const child = spawn(process.execPath,args,{cwd:root,env:{...env,PORT:String(port)},stdio:["ignore","pipe","pipe"]});
      const closed = once(child, "exit");
      let log = "";
      for (const stream of [child.stdout,child.stderr]) stream.on("data", chunk=>{log += chunk});
      async function api(path, method="GET") {
        const res = await fetch(url + "/api/" + path, {method,signal:AbortSignal.timeout(live?75000:5000)});
        assert.equal(res.status,200,path);
        return res.json();
      }
      try {
        for(let n=0;n<100;n++) {
          if (await fetch(url+"/api/health").then(res=>res.ok,()=>false)) break;
          if (child.exitCode !== null) throw new Error(log);
          await delay(80);
        }
        const health=await api("health");
        assert.equal(health.pid,child.pid);
        assert.equal(health.localAI.state,"unconfigured");
        assert.equal(health.analyst.lastOutcome?.degraded,false,"unconfigured is a valid rules-only mode");
        assert.equal(health.models,saved?.models.length ?? 0);
        const boards=(await api("benchmarks/refresh","POST")).boards;
        const news=await api("news/refresh","POST");
        for(let n=0;n<40 && (await api("health")).refreshing.benchmarks;n++) await delay(100);
        const snapshot=await api("rankings");
        const models=snapshot.testedModels;
        const board=boards.find(b=>b.id==="livebench");
        assert.ok(models.length,board.error || "No complete rankings");
        assert.equal(snapshot.health.stale,offline);
        assert.equal(board.stale,offline);
        assert.equal((await api("library")).health.every(item=>Boolean(item.error)===offline),true);
        assert.ok(news.items.length && news.items.every(n=>n.link.startsWith("https://") && Number.isFinite(Date.parse(n.publishedAt))));
        assert.equal(models.length,board.rows.filter(r=>r.score!==null && !r.warning).length);
        assert.ok(models.every(m=>m.slug.startsWith("livebench~") && m.indexVersion.endsWith(board.sourceVersion) && m.priceBlended===null));
        assert.equal(snapshot.winners.price,"");
        assert.ok(boards.some(b=>b.id==="swe-bench-verified" && b.rows.length));
        if (offline) {
          assert.equal(snapshot.updatedAt,saved.updatedAt);
          assert.deepEqual(models,saved.models);
          assert.deepEqual(news.items.map(n=>n.id).sort(),saved.stories);
          assert.equal(news.updatedAt,saved.newsAt);
          assert.match(snapshot.health.warning,/LiveBench/);
        } else {
          saved={models, updatedAt:snapshot.updatedAt, stories:news.items.map(n=>n.id).sort(), newsAt:news.updatedAt};
          if (!live) {
            assert.equal(models.length,2);
            assert.equal(models[0].intelligence,200/3);
            assert.equal(models[1].intelligence,30);
            assert.equal(snapshot.winners.coding,"livebench~glm-test");
          }
        }
        if (process.argv.includes("--browser")) {
          const { readDashboard } = await import("./read-dashboard.mjs");
          await readDashboard(url,board,models,offline);
        }
        assert.doesNotMatch(log,/UNEXPECTED/);
        console.log(offline?"Restart offline":live?"Public network":"Fixture",board.sourceVersion,
          models.length,"configurations",new Set(models.map(m=>m.creator)).size,"teams",news.items.length,"dated items",
          "unmapped",models.filter(m=>m.creator==="Unmapped").length);
      } catch (error) {
        console.error(log.slice(-1500));
        throw error;
      } finally {
        child.kill("SIGTERM");
        await closed;
      }
    }
  } finally { await rm(work,{recursive:true,force:true,maxRetries:4}); }
}
