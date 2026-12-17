// Offline integration test. Node serves the real compiled dashboard and a
// disposable SQLite database. All public responses are fixtures or blocked.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {existsSync} from "node:fs";
import {mkdtemp,rm,access} from "node:fs/promises";
import {once} from "node:events";
import {createServer} from "node:net";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {setTimeout as pause} from "node:timers/promises";
import {chromium} from "playwright-core";

const root = fileURLToPath(new URL("../",import.meta.url));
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
await access(executablePath).catch(()=>{throw new Error("Set PULSE_CHROMIUM to the installed Chrome/Chromium executable.")});
const work = await mkdtemp(join(tmpdir(),"pulse-ui-"));
const socket = createServer();
socket.listen(0,"127.0.0.1");
await once(socket,"listening");
const port=socket.address().port;
const url="http://127.0.0.1:"+port;
socket.close();
await once(socket,"close");
const env = Object.fromEntries(["SystemRoot","SYSTEMROOT","TEMP","TMP","TMPDIR","PATH","LANG"].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
Object.assign(env,{HOME:work,USERPROFILE:work,APPDATA:work,XDG_CONFIG_HOME:work,AI_PULSE_DATA_DIR:work,PORT:String(port),
  AI_PULSE_RESOURCE_DIR:resolve(root,"packages/server"),AI_PULSE_WEB_DIR:resolve(root,"packages/web"),
  DBUS_SESSION_BUS_ADDRESS:"disabled:",NO_PROXY:"127.0.0.1,localhost"});
const server = spawn(process.execPath,["tests/fixture-server.mjs"],{cwd:root,env,stdio:["ignore","pipe","pipe"]});
let log="";
for (const stream of [server.stdout,server.stderr]) stream.on("data",b=>{log=(log+b).slice(-4000)});
const closed=once(server,"exit");
const errors=[], external=[];
let browser;
const json = async path => (await fetch(url+path)).json();
const post = async (path,body,headers={}) => fetch(url+path,{method:"POST",headers:{"content-type":"application/json",...headers},body:JSON.stringify(body)});
async function makePage(width) {
  const p = await browser.newPage({viewport:{width,height:820},reducedMotion:"reduce"});
  p.setDefaultTimeout(5000);
  p.on("pageerror",e=>errors.push(e.message));
  await p.route("**/*", r=>{
    const address = r.request().url();
    if (new URL(address).origin === url) return r.continue();
    external.push(address);
    return r.abort();
  });
  return p;
}
const visible = (p,sel,text) => p.locator(sel).getByText(text,{exact:false}).first().waitFor();
const view = (p,name) => p.locator(".nav-item[data-view="+name+"]").click();
const section = (p,name) => p.locator("[data-library="+name+"]").click();
const label = (p,text) => p.locator("#source-list article").filter({hasText:text}).first();
const button = (loc,name)=>loc.getByRole("button",{name,exact:true}).click();
const layout = async (p,name)=>{
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,name+" page overflow");
};
try {
  for(let n=0;n<100;n++){
    if (await fetch(url+"/api/health").then(r=>r.ok,()=>false)) break;
    if(server.exitCode!==null) throw new Error(log);
    await pause(100);
  }
  const health=await json("/api/health");
  assert.equal(health.app,"ai-pulse");
  assert.equal(health.pid,server.pid);
  assert.equal((await json("/api/local-ai")).state,"unconfigured");
  assert.equal((await post("/api/local-ai/setup",{profile:"compact"})).status,400);
  assert.equal((await post("/api/library",{action:"resume"},{Origin:"https://invalid.example"})).status,403);
  assert.equal((await post("/api/library",{action:"link",input:"file:///bad",network:"x"})).status,400);
  assert.equal((await json("/api/library")).automatic,false);
  assert.equal((await post("/api/benchmarks/refresh",{})).status,200);
  browser=await chromium.launch({executablePath,headless:true,args:["--disable-gpu","--disable-background-networking"]});
  const p=await makePage(1300);
  const documentResponse=await p.goto(url,{waitUntil:"networkidle"});
  assert.match(documentResponse.headers()["content-security-policy"],/script-src 'self'/);
  await view(p,"news");
  await visible(p,"#news-feed","Gemini research");
  await p.selectOption("#news-source","language:pt-BR");
  await visible(p,"#news-feed","lançamento de IA");
  await p.locator("#news-feed").getByText(/Gemini research/).waitFor({state:"hidden"});
  await p.selectOption("#news-source","OpenAI");
  await p.locator("#news-feed").getByText(/Gemini research/).waitFor({state:"hidden"});
  await visible(p,"#news-feed","an AI benchmark");
  await p.fill("#news-search","no match for these words");
  await p.locator("#news-feed").getByText(/an AI benchmark/).waitFor({state:"hidden"});
  await p.fill("#news-search","benchmark");
  await visible(p,"#news-feed","an AI benchmark");
  await view(p,"benchmarks");
  await visible(p,"#rankings-table","Blue");
  await p.click('#rankings-table [data-sort="coding"]');
  await p.click('#rankings-table [data-sort="coding"]');
  assert.match(await p.locator("#rankings-table tbody tr").first().innerText(),/Red/);
  assert.match(await p.locator("#rankings-table tbody tr").last().innerText(),/No code/);
  await p.selectOption("#benchmark-source","coding");
  const results=p.locator("#public-benchmark-view");
  await visible(p,"#public-benchmark-view","Green");
  assert.match(await results.locator("tbody tr").first().innerText(),/Green/);
  assert.match(await results.innerText(),/Red/);
  assert.doesNotMatch(await results.innerText(),/No code/);
  await p.selectOption("#benchmark-lab","OpenAI");
  assert.doesNotMatch(await results.innerText(),/Green/);
  await p.selectOption("#benchmark-lab","all");
  await p.selectOption("#benchmark-source","livebench");
  await visible(p,"#public-benchmark-view","2026-11-06");
  await p.selectOption("#benchmark-suite","Coding");
  assert.match(await results.locator("tbody tr").first().innerText(),/Blue/);
  await p.selectOption("#benchmark-source","swe-bench-verified");
  await visible(p,"#public-benchmark-view","Test harness");
  await p.click("#open-stack");
  assert.equal(await p.locator(".entry-model").first().inputValue(),"legacy-max");
  await p.click("#close-stack");
  await p.click("#chat-fab");
  await p.fill("#chat-input","Quem lidera em programação?");
  await p.click("#chat-send");
  await visible(p,"#chat-messages","Green");
  assert.match(await p.locator("#chat-messages").innerText(),/95\.00 pontos/);
  assert.ok(await p.locator("#chat-messages a").count()>=1);
  await p.fill("#chat-input","Quem lidera em programação no LiveBench?");
  await p.click("#chat-send");
  await visible(p,"#chat-messages","90.00/100");
  assert.match(await p.locator("#chat-messages").innerText(), /Blue — 90.00\/100/);
  await p.click("#chat-close");
  await view(p,"sources");
  await section(p,"labs");
  await button(label(p,"Anthropic"),"Exclude");
  await label(p,"Anthropic").getByText("Include").waitFor();
  await section(p,"discover");
  await p.locator("#source-list").getByText("Universo Programado",{exact:true}).waitFor();
  await p.selectOption("#discover-language","PT-BR");
  await p.selectOption("#discover-mode","link");
  await visible(p,"#source-list","Universo Programado · TikTok");
  assert.equal(await p.locator("#source-list article").count(),1);
  assert.equal(await p.locator("#source-list article button").first().textContent(),"Save link");
  await p.selectOption("#discover-language","");
  await p.selectOption("#discover-mode","feed");
  await p.selectOption("#discover-network","bluesky");
  await visible(p,"#source-list","Jay Alammar");
  assert.equal(await p.locator("#source-list article").count(),2);
  await section(p,"feeds");
  await button(label(p,"OpenAI"),"Mute");
  await label(p,"OpenAI").getByText("Enable").waitFor();
  assert.equal((await json("/api/news?source=OpenAI")).items.length,0);
  await section(p,"local");
  await visible(p,"#source-list","Qwen3.5 2B");
  await section(p,"following");
  await p.selectOption("#profile-network","bluesky");
  await p.fill("#profile-input","@unavailable.example");
  await p.click('#follow-form button[value="test"]');
  await visible(p,"#source-status","429");
  await p.fill("#profile-input","@pulse.example");
  await p.click('#follow-form button[value="test"]');
  await visible(p,"#source-status","Feed verified");
  await p.click("#follow-submit");
  await visible(p,"#source-list","@pulse.example");
  await view(p,"videos");
  await visible(p,"#creators-feed","<img src=x");
  assert.equal(await p.locator("#creators-feed img").count(),0);
  assert.equal(await p.evaluate(()=>window.__injected),undefined);
  await view(p,"sources");
  await button(label(p,"@pulse.example"),"Mute");
  await label(p,"@pulse.example").getByText("Enable").waitFor();
  await p.reload({waitUntil:"networkidle"});
  await view(p,"sources");
  await button(label(p,"@pulse.example"),"Enable");
  await label(p,"@pulse.example").getByText("Mute",{exact:true}).waitFor();
  await button(label(p,"@pulse.example"),"Remove");
  await label(p,"@pulse.example").waitFor({state:"detached"});
  for(const [link,name] of [["https://x.com/sample/status/1234","X example"],["https://youtu.be/x3_A1bC-000","YT example"],
    ["https://www.tiktok.com/@blog/video/123456789012","TikTok example"]]){
    await p.fill("#profile-input",link);
    await p.fill('#follow-form [name="label"]',name);
    await p.click("#follow-submit");
    await visible(p,"#source-list",name);
  }
  await section(p,"transfer");
  await p.click("#show-links");
  const exported=JSON.parse(await p.inputValue("#link-list"));
  assert.ok(exported.some(row=>row.name==="YT example"));
  assert.ok(exported.every(row=>Object.keys(row).sort().join(",")==="kind,name,url"));
  assert.equal((await post("/api/library",{action:"importLinks",input:"https://x.com/newuser\njavascript:bad"})).status,400);
  assert.equal((await json("/api/library")).entries.some(row=>row.handle==="@newuser"),false);
  await p.fill("#link-list","https://www.instagram.com/pulseexample/\nhttps://x.com/sample/status/1234");
  await p.click("#review-links");
  await visible(p,"#source-status","1 new bookmark");
  await p.click("#add-links");
  await visible(p,"#source-list","@pulseexample");
  await view(p,"videos");
  await visible(p,"#creators-feed","X example");
  await p.selectOption("#creator-network","x");
  assert.doesNotMatch(await p.locator("#creators-feed").innerText(),/YT example/);
  await p.fill("#creator-search","not found");
  await visible(p,"#creators-feed","No recent items");
  await p.fill("#creator-search","");
  await p.selectOption("#creator-network","");
  await visible(p,"#creators-feed","YT example");
  assert.equal(await p.locator("iframe").count(),0);
  assert.deepEqual(external,[]);
  for(const [provider,origin] of [["YouTube","https://www.youtube-nocookie.com"],["TikTok","https://www.tiktok.com"]]){
    const embedRequest = p.waitForRequest(req => new URL(req.url()).origin === origin);
    await button(p.locator("#creators-feed"),"Load "+provider+" player");
    const frame = p.locator("#media-player[open] iframe");
    await frame.waitFor();
    assert.equal(new URL(await frame.getAttribute("src")).origin,origin);
    assert.doesNotMatch(await frame.getAttribute("sandbox"),/top-navigation|popups|forms/);
    assert.ok(await p.locator("#player-link").isVisible());
    await embedRequest;
    await p.click("#close-player");
    await p.locator("iframe").waitFor({state:"detached"});
  }
  assert.deepEqual(external.map(x=>new URL(x).origin),["https://www.youtube-nocookie.com","https://www.tiktok.com"]);
  assert.equal(await p.locator("#chat-web").isVisible(),false);
  // No account, runtime or network required. Inspect only the browser request.
  const chat = await makePage(390);
  const searches = [];
  await chat.route("**/api/chat/models",r=>r.fulfill({json:{
    models:[{id:"local-test",label:"Fixture",description:"Offline"}],searchBackend:"tavily",searchEnabled:true,
  }}));
  await chat.route("**/api/chat",r=>{
    searches.push(r.request().postDataJSON().searchWeb);
    return r.fulfill({json:{reply:"Answer "+searches.length,toolsUsed:[]}});
  });
  await chat.goto(url,{waitUntil:"networkidle"});
  await chat.click("#chat-fab");
  const box=chat.locator("#chat-web");
  for (const [i,phrase] of ["Não pesquise na web","Synthetic public request","Only from saved data"].entries()){
    assert.equal(await box.isChecked(),false);
    if (i===1) await box.check();
    await chat.fill("#chat-input",phrase);
    await chat.click("#chat-send");
    await visible(chat,"#chat-messages","Answer "+(i+1));
  }
  assert.deepEqual(searches,[false,true,false]);
  await chat.close();
  const widget=await makePage(570);
  await widget.goto(url+"/widget");
  await visible(widget,"#widget-rows","Blue");
  await widget.click('[data-sort="priceBlended"]');
  assert.match(await widget.locator("#widget-rows tr").first().innerText(),/Green/);
  for(const w of [320,390,1360]){
    await p.setViewportSize({width:w,height:820});
    for(const name of ["sources","videos","benchmarks","news","overview"]){
      await view(p,name);
      await layout(p,w+" "+name);
    }
  }
  await post("/api/rankings/refresh",{});
  for(let i=0;i<50 && !(await json("/api/rankings")).health.stale;i++)await pause(50);
  const snapshot=await json("/api/rankings");
  assert.ok(snapshot.health.stale,"incomplete snapshot should mark cache stale");
  assert.equal(snapshot.testedModels.length,4,"incomplete snapshots retain the last good rows");
  assert.equal((await json("/api/library")).labs.includes("Anthropic"),false);
  assert.deepEqual(errors,[]);
  console.log("Dashboard, health, SQLite, widget, 3 widths, offline errors, citations, profiles and click-only embeds OK");
} catch(e){
  console.error(log);
  throw e;
} finally {
  await browser?.close();
  if(server.exitCode===null){
    server.kill("SIGTERM");
    const timer=setTimeout(()=>server.kill("SIGKILL"),7000);
    await closed;clearTimeout(timer);
  }
  await rm(work,{recursive:true,force:true,maxRetries:3});
}
