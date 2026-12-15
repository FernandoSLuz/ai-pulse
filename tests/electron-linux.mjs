// Launch only a packaged Linux test copy with its own X server and user data.
// No desktop notifications, login items, external browser or personal DB.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdtemp, mkdir, rm, writeFile, readFile} from "node:fs/promises";
import {once} from "node:events";
import {createServer} from "node:net";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import {_electron} from "playwright-core";

assert.equal(process.platform,"linux");
const dir=await mkdtemp(join(tmpdir(),"pulse-electron-"));
const home=join(dir,"home"), config=join(home,".config"), profile=join(config,"AI Pulse");
const executablePath=resolve(process.argv[2]||"packages/widget/release/linux-unpacked/ai-pulse");
const expected=JSON.parse(await readFile("package.json","utf8")).version;
const env={HOME:home,PATH:"/usr/bin:/bin",LANG:"C.UTF-8",XDG_RUNTIME_DIR:join(dir,"run"),XDG_CONFIG_HOME:config,
  XDG_CACHE_HOME:join(home,".cache"),XDG_DATA_HOME:join(home,".local/share"),
  XDG_CURRENT_DESKTOP:"X11",XDG_SESSION_TYPE:"x11",DBUS_SESSION_BUS_ADDRESS:"disabled:",NO_AT_BRIDGE:"1",ELECTRON_NO_ATTACH_CONSOLE:"1"};
await mkdir(env.XDG_RUNTIME_DIR,{mode:0o700});
await mkdir(join(profile,"data"),{recursive:true});
const sock=createServer().listen(0,"127.0.0.1");
await once(sock,"listening");
const port=sock.address().port;
sock.close();await once(sock,"close");
const base="http://127.0.0.1:"+port;
await writeFile(join(profile,"config.json"),JSON.stringify({port,autoLaunch:false,setupComplete:false,leaderboard:{mode:"window",show:true}}));
process.env.AI_PULSE_DATA_DIR=join(profile,"data");
const {setMeta,getDb}=await import("../packages/server/dist/db.js");
setMeta("library_v1",JSON.stringify({automatic:false}));
getDb().close();
const x=spawn(process.env.PULSE_XVFB || "Xvfb", ["-displayfd","1","-nolisten","tcp","-screen","0","1440x900x24","-noreset"],{env,stdio:["ignore","pipe","inherit"]});
const stopped=once(x,"exit");
let app;
try {
  const [display]=await Promise.race([once(x.stdout,"data"),stopped.then(()=>{throw new Error("Xvfb failed")})]);
  env.DISPLAY=":"+display.toString().trim();
  assert.match(env.DISPLAY,/^:\d+$/);
  app=await _electron.launch({executablePath,env,timeout:20000,args:["--disable-gpu","--ozone-platform=x11","--disable-background-networking"]});
  let settings, board;
  for (let attempt=0;attempt<100 && (!settings || !board);attempt++){
    settings=app.windows().find(w=>w.url().endsWith("/settings.html"));
    board=app.windows().find(w=>w.url().endsWith("/widget"));
    if(!settings || !board)await pause(150);
  }
  assert.ok(settings && board,"settings and widget must both be available");
  assert.equal(await app.evaluate(({app})=>app.getPath("userData")),profile);
  const health=await (await fetch(base+"/api/health")).json();
  assert.equal(health.version,expected);
  assert.equal(health.port,port);
  assert.equal((await (await fetch(base+"/api/library")).json()).automatic,false);
  assert.equal((await (await fetch(base+"/api/local-ai")).json()).state,"unconfigured");
  for(const page of [settings,board]){
    assert.equal(await page.evaluate(()=>typeof window.require),"undefined");
    assert.equal(await page.evaluate(()=>typeof window.process),"undefined");
    assert.equal(await page.locator("iframe").count(),0);
  }
  await settings.waitForFunction(()=>document.querySelector("#local-profile").options.length>=3,null,{timeout:8000});
  await settings.selectOption("#local-profile","compact",{timeout:5000});
  assert.match(await settings.locator("#local-plan").textContent(),/Qwen3.5 0.8B.*Q4_K_M.*Apache-2.0/);
  assert.match(await settings.locator("#local-hardware").textContent(),/GiB RAM/);
  assert.equal(await settings.locator("#local-toggle").isVisible(),false);
  assert.ok(await board.locator("#widget-rows").count());
  console.log("Packaged Electron "+expected+" · child health, private profile, local plan, isolated renderers and widget OK");
} catch(error) {
  console.error("Windows",app?.windows().map(w=>w.url().split("/").at(-1)));
  console.error((await readFile(join(profile,"logs/server.log"),"utf8").catch(()=>"")).slice(-1000));
  throw error;
} finally {
  try { await app?.close(); }
  finally {
    x.kill("SIGTERM"); await stopped;
    await rm(dir,{recursive:true,force:true,maxRetries:3});
  }
}
await assert.rejects(fetch(base+"/api/health",{signal:AbortSignal.timeout(1500)}),"child must stop with app");
