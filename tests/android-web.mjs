// Exercise the WebView bundle FROM the two APKs with a synthetic, deny-by-default
// transport. Native Java tests and a separate device run cover the real bridge.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
const version=JSON.parse(readFileSync("package.json","utf8")).version;
const python = process.env.PYTHON || (process.platform === "win32" ? ["python", "python3"] : ["python3", "python"])
  .find(cmd => spawnSync(cmd, ["--version"], { stdio: "ignore" }).status === 0) || "python3";
function assets(abi) {
  const apk="out/AI-Pulse-"+version+"-Android-"+abi+"-test.apk";
  const data=execFileSync(python, ["-c",
    "import sys,zipfile,json,base64\nwith zipfile.ZipFile(sys.argv[1]) as z:\n print(json.dumps({'/'+n[7:]:base64.b64encode(z.read(n)).decode() for n in z.namelist() if n.startswith('assets/')}))", apk],
    {encoding:"utf8",maxBuffer:8*1024*1024});
  return Object.fromEntries(Object.entries(JSON.parse(data)).map(([k,v])=>[k,Buffer.from(v,"base64")]));
}
const files=assets("arm64-v8a");
const basic=assets("basic");
assert.deepEqual(Object.keys(files).filter(k=>k!=="/llama-license.txt").sort(),Object.keys(basic).sort());
for (const [name,bytes] of Object.entries(basic)) assert.ok(files[name].equals(bytes),"Mismatched APK asset "+name);
const config=JSON.parse(files["/sources.json"]);
const origin="https://appassets.androidplatform.net";
const types={js:"text/javascript",css:"text/css",png:"image/png",html:"text/html",json:"application/json"};
const source=readFileSync("packages/android/src/com/aipulse/mobile/MainActivity.java","utf8");
const csp=source.match(/String CSP = ([\s\S]*?)";\s*\n/)[1].replace(/"\s*\+\s*"/g,"").slice(1);
assert.match(csp,/frame-src 'none'/);
let online=true, supported=true, broken=false;
const failures=[], reads=[], ops=[];
const now=new Date().toISOString();
function payload(input) {
  if (!online) throw new Error("A read was attempted offline");
  if (input==="https://livebench.ai/") return '<script src="/static/js/main.12345678.js"></script>';
  if (input==="https://livebench.ai/static/js/main.12345678.js") return 'const dates=["20261106"];throw Error("never execute")';
  if (input==="https://livebench.ai/data/20261106/categories.json") return '{"Coding":["C"],"Research":["R"],"_overall_weights":{"Coding":1.5}}';
  if (input==="https://livebench.ai/data/20261106/table.csv") return broken ? "bad" : "model,C,R\nModel 0,50,55\nModel 1,50,95\nModel 2,0,90";
  if (input==="https://raw.githubusercontent.com/SWE-bench/swe-bench.github.io/master/data/leaderboards.json")
    return '{"leaderboards":[{"name":"Verified","results":[{"agent":"Test","model_display":"Archive","resolved":72}]}]}';
  if (input.startsWith("https://www.youtube.com/feeds/videos.xml?channel_id=")) {
    const id=new URL(input).searchParams.get("channel_id");
    return '<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015"><yt:channelId>'+id.slice(2)+'</yt:channelId><entry><yt:videoId>abc12345678</yt:videoId><published>'+now+'</published><title>Local AI testing</title></entry></feed>';
  }
  const feed=config.feeds.find(f=>f.url===input);
  if (!feed) throw new Error("Unexpected destination "+input);
  if (broken) return "<!DOCTYPE x><rss/>";
  const pt=feed.language==="pt-BR";
  return "<rss><channel><item><title>"+(pt?"Google anuncia modelo de IA no Brasil":"OpenAI launches new AI model")+
    "</title><pubDate>"+now+"</pubDate><link>https://example.org/"+(pt?"pt":"en")+"?utm_source=tracker</link>"+
    '<description><![CDATA[<img src=x onerror="window.__injected=true"> <script>attack()</script> AI summary]]></description>'+
    "</item><item><title>OpenAI fake news</title><pubDate>"+now+"</pubDate><link>javascript:alert(1)</link></item></channel></rss>";
}
const executablePath = process.env.PULSE_CHROMIUM || (
  process.platform === "linux" ? ["/usr/bin/chromium","/usr/bin/google-chrome","/usr/bin/google-chrome-stable"] :
  process.platform === "darwin" ? [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  ] : process.platform === "win32" ? [
    join(process.env.PROGRAMFILES || "C:\\Program Files","Google/Chrome/Application/chrome.exe"),
    join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)","Google/Chrome/Application/chrome.exe"),
    join(process.env.LOCALAPPDATA || "","Google/Chrome/Application/chrome.exe"),
    join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)","Microsoft/Edge/Application/msedge.exe"),
    join(process.env.PROGRAMFILES || "C:\\Program Files","Microsoft/Edge/Application/msedge.exe"),
  ] : []
).find(candidate => candidate && existsSync(candidate));
if (!executablePath) throw new Error("Set PULSE_CHROMIUM to the installed Chrome/Chromium executable.");
const browser=await chromium.launch({executablePath,args:["--disable-background-networking","--disable-gpu"]});
try {
  const p=await browser.newPage({viewport:{width:360,height:780},reducedMotion:"reduce",serviceWorkers:"block"});
  p.setDefaultTimeout(7000);
  p.on("pageerror",e=>failures.push(e.message));
  await p.route("**/*",async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    try {
      assert.equal(url.origin,origin);
      assert.equal(req.method(),"GET");
      assert.equal(url.search,"");
      if (files[path]) return route.fulfill({body:files[path],contentType:types[path.split(".").pop()],
        headers:{"Content-Security-Policy":csp,"X-Content-Type-Options":"nosniff"}});
      assert.equal(req.headers()["x-pulse"],"v1");
      ops.push(path);
      const input=decodeURIComponent(req.headers()["x-pulse-input"]||"");
      if(path==="/device/network") return route.fulfill({json:online});
      if(path==="/device/status") return route.fulfill({json:{ram:9*1024**3,available:5*1024**3,
        arch:"arm64-v8a",supported,installed:"",busy:false,paused:false}});
      assert.equal(path,"/device/read");
      reads.push(input);
      return route.fulfill({body:payload(input),contentType:"text/plain"});
    } catch (err) { failures.push(err.message); return route.abort(); }
  });
  const view=name=>p.click(".nav-item[data-view="+name+"]");
  const section=name=>p.click("[data-library="+name+"]");
  const has=(sel,str)=>p.locator(sel).getByText(str).first().waitFor();
  const status=()=>p.locator("#connection-status").textContent();
  const call=(path,body)=>p.evaluate(async ([path,body])=>(await import("/mobile.js")).request(path,
    body ? {method:"POST",body:JSON.stringify(body)}:{}),[path,body]);
  await p.goto(origin+"/index.html",{waitUntil:"networkidle"});
  assert.equal(reads.length,0,"Android first launch must wait for manual refresh");
  await p.click("#device-refresh");
  await p.waitForFunction(()=>document.querySelector("#device-refresh").textContent.trim()==="Refresh all" && performance.getEntriesByName(location.origin+"/device/read").length>1 && !document.querySelector("#device-refresh").disabled);
  assert.deepEqual(failures,[]);
  assert.equal(reads.filter(url=>config.feeds.some(f=>f.url===url)).length,config.feeds.length);
  assert.equal((await call("/api/news")).items.length,2,"duplicate URLs must collapse");
  await view("news");
  await has("#news-feed","OpenAI launches");
  assert.equal(await p.locator("#news-feed img, #news-feed script").count(),0);
  assert.equal(await p.evaluate(()=>Boolean(window.__injected)),false);
  assert.doesNotMatch(await p.locator("#news-feed").innerText(),/fake news/);
  await p.selectOption("#news-source","language:pt-BR");
  await has("#news-feed","Google anuncia");
  await view("benchmarks");
  await has("#rankings-table","Model 1");
  for (const width of [320,360,412]) {
    await p.setViewportSize({width,height:780});
    assert.equal(await p.locator("#rankings-table").evaluate(el=>el.parentElement.scrollWidth<=el.parentElement.clientWidth+1),true,"horizontal score clipping at "+width);
    assert.equal(await p.locator("#rankings-table tbody tr").first().locator("td").nth(3).innerText(),"68.00");
    assert.equal(await p.locator("#rankings-table tbody tr").first().locator("td").nth(4).isVisible(),true);
  }
  await p.click('#rankings-table [data-sort="coding"]');
  assert.deepEqual(await p.locator("#rankings-table tbody tr td:first-child").allTextContents(),["1","1","3"]);
  await p.selectOption("#benchmark-source","livebench:Research");
  await has("#public-benchmark-view","LiveBench 2.0 · Research");
  assert.match(await p.locator("#public-benchmark-view tbody tr").first().innerText(),/Model 1/);
  await p.selectOption("#benchmark-source","ranked");
  await p.click("#chat-fab");
  assert.equal(await p.evaluate(()=>document.activeElement.id),"chat-close","keep soft keyboard closed until requested");
  await p.fill("#chat-input","Quem lidera em programação?");
  await p.click("#chat-send");
  await has("#chat-messages","50.00/100");
  assert.match(await p.locator("#chat-messages").innerText(),/Model 1 · Model 0/);
  await p.click("#chat-close");
  const attacks=await p.evaluate(async ()=>{
    const {newsFeed,youtubeFeed}=await import("/mobile-feeds.js");
    const bad=[];
    for(const xml of ["<!DOCTYPE rss><rss/>","<!ENTITY a 'x'><rss/>","<?xml-stylesheet href='https://x.invalid'?><rss/>","<feed>"]) {
      try { newsFeed({source:"Test",tier:1},xml); } catch(e) { bad.push(e.message); }
    }
    try {youtubeFeed({channelId:"UC0123456789012345678901"},"<feed><channelId>UCother</channelId></feed>");}
    catch(e){bad.push(e.message);}
    return bad;
  });
  assert.equal(attacks.length,5);
  assert.match(attacks.at(-1),/mismatch/);
  await view("sources");
  await section("local");
  await has("#source-list","Qwen3.5 2B");
  const info=p.locator("#source-list details").first();
  await info.locator("summary").click();
  assert.match(await info.locator("a").getAttribute("href"),/^https:\/\/huggingface.co\/unsloth\/[^/]+\/blob\/[\da-f]{40}\/[\w.-]+\.gguf$/);
  assert.match(await info.innerText(),/SHA-256 · [\da-f]{64}/);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"mobile overflow");
  await call("/api/library",{action:"link",input:"https://youtu.be/abc12345678"});
  await section("following");
  assert.equal(await p.locator("iframe, #source-list button:has-text('player')").count(),0);
  assert.equal(ops.some(x=>/ask|import/.test(x)),false);
  const before=await call("/api/rankings");
  assert.equal(before.testedModels.length,3);
  broken=true;
  const partial=await call("/api/rankings/refresh");
  assert.ok(partial.health.stale && partial.health.warning);
  assert.equal(partial.updatedAt,before.updatedAt);
  assert.equal((await call("/api/news/refresh")).items.length,2);
  assert.ok((await call("/api/library")).health.every(row=>row.error));
  supported=false;
  online=false;
  const initialReads=reads.length;
  await p.reload({waitUntil:"networkidle"});
  assert.match(await status(),/Offline/);
  assert.equal((await call("/api/news")).items.length,2);
  assert.equal((await call("/api/rankings")).testedModels.length,3);
  assert.ok((await call("/api/library")).entries.some(c=>c.type==="post" && !c.feed));
  await p.click("#device-refresh");
  await view("sources");
  await section("local");
  await has("#source-list","basic curation only");
  assert.equal(await p.locator("#source-list button:enabled").count(),0);
  await section("transfer");
  await p.fill("#link-list","https://bsky.app/profile/test.example\nhttps://youtu.be/abc12345678");
  await p.click("#review-links");
  await has("#source-status","1 new bookmark");
  await p.click("#add-links");
  // The preview already contains the handle. Wait for the IndexedDB commit
  // and the switch back to Following before terminating the page.
  await has("#source-status","Saved on this device.");
  assert.equal(await p.locator("#link-transfer").isVisible(),false);
  await has("#source-list","@test.example");
  await p.reload({waitUntil:"networkidle"});
  const portable = (await call("/api/library")).entries.filter(p=>p.handle==="@test.example");
  assert.equal(portable.length,1);
  assert.equal(portable[0].feed,null);
  assert.equal(reads.length,initialReads);
  assert.deepEqual(failures,[]);
  console.log("APK dashboard OK · manual first run, 26 feeds, ties, cache after failures, offline restart, link-only posts, SHA-256 and hostile XML");
} catch (err) {
  if(failures.length) console.error(failures.slice(0,4));
  throw err;
} finally { await browser.close(); }
