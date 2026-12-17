// Optional browser layer for the default-source test. Render the actual API
// response, and block every external subresource (including media and embeds).
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
import { join } from "node:path";

export async function readDashboard(url, board, models, offline) {
  const executablePath = process.env.PULSE_CHROMIUM || (
    process.platform === "linux" ? ["/usr/bin/chromium", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"] :
    process.platform === "darwin" ? [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
      "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    ] : process.platform === "win32" ? [
      join(process.env.PROGRAMFILES || "C:\\Program Files", "Google/Chrome/Application/chrome.exe"),
      join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Google/Chrome/Application/chrome.exe"),
      join(process.env.LOCALAPPDATA || "", "Google/Chrome/Application/chrome.exe"),
      join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Microsoft/Edge/Application/msedge.exe"),
      join(process.env.PROGRAMFILES || "C:\\Program Files", "Microsoft/Edge/Application/msedge.exe"),
    ] : []
  ).find(candidate => candidate && existsSync(candidate));
  if (!executablePath) throw new Error("Set PULSE_CHROMIUM to the installed Chrome/Chromium executable.");
  const browser = await chromium.launch({ executablePath, headless:true,
    args:["--disable-gpu", "--disable-background-networking"] });
  try {
    const page = await browser.newPage({ viewport:{width:1320, height:850}, reducedMotion:"reduce" });
    const errors = [], outbound = [];
    page.setDefaultTimeout(8000);
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => {
      const address = new URL(route.request().url());
      if (address.origin === url) return route.continue();
      outbound.push(address.origin);
      return route.abort();
    });
    await page.goto(url, { waitUntil:"networkidle" });
    await page.click('.nav-item[data-view="news"]');
    const cards = page.locator("#news-feed article");
    await cards.first().waitFor();
    const stories = await cards.evaluateAll(nodes => nodes.map(node => ({
      address:node.querySelector("h3 a")?.href,
      title:node.querySelector("h3")?.textContent.trim(),
      source:node.querySelector(".source-tier")?.textContent.trim(),
      date:node.querySelector(".news-meta span:nth-child(2)")?.textContent,
    })));
    assert.ok(stories.length && stories.every(item => item.source && item.title &&
      item.address?.startsWith("https://") && /\d{4}/.test(item.date)), "Missing title, publisher, date or link");
    assert.equal(new Set(stories.map(item => item.address)).size, stories.length, "Duplicate article in the rendered page");
    const publisher = stories[0].source;
    await page.selectOption("#news-source",publisher);
    await page.waitForFunction(name => {
      const text = [...document.querySelectorAll("#news-feed .source-tier")];
      return text.length && text.every(n => n.textContent === name);
    }, publisher);
    await page.click('.nav-item[data-view="benchmarks"]');
    const first = page.locator("#rankings-table tbody tr").first();
    await first.waitFor();
    assert.ok((await first.innerText()).includes(models[0].name), "Dashboard does not match the overall API leader");
    // Check a capability against the source cells, including any actual ties.
    const suite = board.columns.some(c => c.key === "Research") ? "Research" : "Coding";
    const highest = Math.max(...board.rows.map(row => row.values[suite]).filter(Number.isFinite));
    assert.ok(Number.isFinite(highest), "Missing test suite");
    const leaders = board.rows.filter(row => row.values[suite] === highest);
    await page.selectOption("#benchmark-source","livebench:" + suite);
    const results = page.locator("#public-benchmark-view tbody tr");
    await results.first().waitFor();
    assert.ok(leaders.length > 0, "No leaders for measured suite");
    const topRows = (await results.allInnerTexts()).slice(0, leaders.length);
    for (const entry of leaders) assert.ok(topRows.some(row => row.includes(entry.name)), "Leader missing from suite");
    await page.click("#chat-fab");
    await page.fill("#chat-input","Quem lidera em " + (suite==="Research" ? "pesquisa" : "programação") + " no LiveBench?");
    await page.click("#chat-send");
    const chat = page.locator("#chat-messages");
    await chat.getByText(highest.toFixed(2)+"/100", {exact:false}).first().waitFor();
    const answer = await chat.innerText();
    for (const entry of leaders) assert.ok(answer.includes(entry.name), "Answer lost a tied leader");
    assert.ok(answer.includes(board.sourceVersion), "Answer omitted the evaluation version");
    assert.equal(answer.includes("dados em cache"), offline, "Wrong freshness for displayed result");
    assert.ok(await chat.locator('a[href="'+board.sourceUrl+'"]').count() > 0, "Missing source citation");
    assert.deepEqual(outbound, []);
    assert.deepEqual(errors, []);
    console.log("Rendered",offline?"offline":"online",stories.length,"visible stories,",suite,
      leaders.length,"leader(s), PT answer, source and freshness OK");
  } finally {
    await browser.close();
  }
}
