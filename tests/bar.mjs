// Load only the project's own QML JavaScript helpers in an empty context.
// External strings are passed as values, never evaluated.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
const base = new URL("../packages/omarchy-plugin/fernando.ai-pulse/", import.meta.url);
const qml = readFileSync(new URL("AiPulse.qml", base), "utf8");
const helpers = readFileSync(new URL("PulseData.js", base), "utf8");
const bar = runInNewContext(helpers + "\n;({ widgetText,score,modelLink,degraded,snapshot })", Object.create(null));
const unsafe = '<img src="https://invalid.example/pixel"/>&#60;script>\u202E';
assert.doesNotMatch(bar.widgetText(unsafe),/[&<>\u202E]/);
assert.match(qml,/text: PulseData\.widgetText\(root\.barText\)/);
assert.match(qml,/tooltipText: PulseData\.widgetText\(root\.barTooltip\)/);
assert.doesNotMatch(qml,/^\s+Text \{\s*(?!\s|textFormat: Text\.PlainText)/m);
assert.doesNotMatch(qml,/\.run\([^)\n]*\+/);
for(const address of ["https://livebench.ai/","https://artificialanalysis.ai/models/test-1.0"]) {
  assert.equal(bar.modelLink(address), address);
}
for(const address of ["file:///tmp/model","javascript:alert()","https://evil.example/","https://livebench.ai/?a=1",
  "https://artificialanalysis.ai/models/a;whoami","https://artificialanalysis.ai/models/../secret"]) {
  assert.equal(bar.modelLink(address),"");
}
assert.equal(bar.score(0),"0.0");
assert.equal(bar.score(null),"—");
assert.equal(bar.score("42"),"—");
const outcome = {source:"rules",degraded:true};
for (const mode of ["paused","unconfigured"]) assert.equal(bar.degraded(mode,outcome),false);
for (const mode of ["error","degraded","ready"]) assert.equal(bar.degraded(mode,outcome),true);
assert.equal(bar.degraded("ready",{source:"local"}),false);
assert.equal(bar.snapshot(JSON.stringify({models:[{slug:"safe",name:unsafe,intelligence:0}]})).models.length,1);
for(const invalid of [null, [null], [{name:"X",slug:"x",intelligence:"42"}], new Array(3001).fill({})]) {
  assert.throws(()=>bar.snapshot(JSON.stringify({models:invalid})));
}
console.log("Bar text safety, links, model validation, optional AI and zero scores OK");
