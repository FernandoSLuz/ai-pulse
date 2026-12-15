import { exportLinks, reviewLinks } from "./shared/transfer.js";
import { resolveCatalog, LABS, REVIEWED, RECOMMENDATIONS } from "./shared/curation.js";
import { NETWORKS, parseProfile, playerFor } from "./shared/social.js";
import { externalLink } from "./shared/urls.js";

const byId = id => document.getElementById(id);
const date = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : "—";
const mb = bytes => (bytes / 1e6).toFixed(1) + " MB";
const networkLabel = entry => NETWORKS[entry.network]?.label ?? "Link";

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}
function link(label, url) {
  const address = externalLink(url);
  if (!address) return element("span", label);
  return Object.assign(element("a", label), { href: address, target: "_blank", rel: "noopener noreferrer" });
}
function button(label, onClick, primary = false) {
  const node = element("button", label, "btn " + (primary ? "btn-primary" : "btn-ghost"));
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}
function card(title, url, detail, note, actions = []) {
  const root = element("article", "", "source-row");
  const copy = element("div");
  copy.append(element("span", detail, "source-kicker"), link(title, url));
  if (note) copy.append(element("p", note, "muted"));
  const controls = element("div", "", "inline-actions");
  controls.append(...actions);
  root.append(copy, controls);
  return root;
}

function preview(entry, android) {
  if (android) return [];
  let url;
  try { url = playerFor(entry); } catch { return []; }
  if (!url) return [];
  const provider = networkLabel(entry);
  const action = button("Load " + provider + " player", () => {
    const modal = byId("media-player");
    byId("player-title").textContent = provider + " · " + entry.name;
    byId("player-link").href = externalLink(entry.url);
    const frame = document.createElement("iframe");
    frame.title = entry.name;
    frame.sandbox = "allow-scripts allow-same-origin allow-presentation";
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    frame.allow = "fullscreen; encrypted-media; picture-in-picture";
    frame.src = url;
    byId("player-slot").replaceChildren(frame);
    modal.showModal();
  });
  action.title = "Connects to " + provider + " only when clicked. The provider can see your IP address.";
  return [action];
}

// This module renders only DOM text, typed actions and approved links. There is
// no provider HTML, tracker pixel, thumbnail fetch or social widget script.
export function createLibrary({ request, android, changed, localChanged }) {
  let data, section = "following", checking = false, generation = 0, localTimer;
  const form = byId("follow-form");
  const address = byId("profile-input");
  const network = byId("profile-network");
  const list = byId("source-list");
  const status = byId("source-status");
  const dialog = byId("media-player");
  byId("close-player").onclick = () => dialog.close();
  dialog.addEventListener("close", () => byId("player-slot").replaceChildren());
  for (const [key, adapter] of Object.entries(NETWORKS)) {
    network.add(new Option(adapter.label, key));
    byId("creator-network").add(new Option(adapter.label, key));
  }

  function tell(message, error = false) {
    status.classList.toggle("source-warning", error);
    status.replaceChildren(document.createTextNode(message));
  }
  const report = error => {
    let message = error.message;
    try { message = JSON.parse(message).error ?? message; } catch { /* plain error */ }
    tell(message || "Source unavailable. Saved items are unchanged.", true);
  };
  function describe() {
    let networkId = network.value, post = false, playable = false, channelId = false;
    try {
      const entry = resolveCatalog(parseProfile(address.value, network.value), data?.channels ?? []);
      channelId = Boolean(entry.channelId);
      networkId = entry.network;
      post = entry.type === "post";
      playable = Boolean(playerFor(entry)) && !android;
    } catch { /* show guidance for the selected network while typing */ }
    const feed = !post && (networkId === "bluesky" || (networkId === "youtube" && channelId));
    byId("profile-help").textContent = NETWORKS[networkId].label + " · " + (feed
      ? "Test reads the public feed. Follow saves it and includes it in refreshes."
      : (post ? "Single post. " : "Profile link. ") + (playable ? "Player loads only on request. " : "") +
        "No automatic feed. Test checks the address only. Open it to verify the account.");
    if (!post && networkId === "youtube" && !channelId) {
      byId("profile-help").textContent = "YouTube · Save any @handle as a link. For a public feed, paste a channel ID (UC…), a youtube.com/channel/UC… address or an Atom feed URL. Reviewed handles also work.";
    }
    byId("follow-submit").textContent = feed ? "Follow" : "Save link";
    byId("link-submit").hidden = !feed;
  }
  form.addEventListener("input", () => { describe(); tell(""); });
  form.addEventListener("submit", event => {
    event.preventDefault();
    action({ action: event.submitter?.value ?? "test", ...Object.fromEntries(new FormData(form)) }, true);
  });
  describe();

  async function action(payload, reset = false) {
    if (checking) return;
    checking = true;
    const active = document.activeElement;
    const previous = active?.textContent;
    const busyButton = active instanceof HTMLButtonElement && active.closest(".library-panel");
    if (busyButton) { active.disabled = true; active.textContent = "Checking…"; }
    const submitted = address.value;
    tell(payload.input && payload.action !== "link" ? "Checking source…" : "Saving…");
    try {
      const result = await request("/api/library", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), timeoutMs: 45000,
      });
      if (payload.action === "test") {
        const { profile: p, recent } = result;
        tell(p.feed ? "Feed verified · " + recent + " recent items. " : "Valid address only. Verify the original before saving. ");
        status.append(link(p.name, p.url));
        if (busyButton && !reset) status.scrollIntoView({ block: "nearest" });
        return;
      }
      if (reset && address.value === submitted) { form.reset(); describe(); }
      if (payload.action === "importLinks") {
        links.value = "";
        section = "following";
      }
      generation++;
      data = result;
      render();
      tell(payload.action === "remove" ? "Removed from this device." : "Saved on this device.");
      await changed(data);
    } catch (error) {
      report(error);
      if (!reset) status.scrollIntoView({ block: "nearest" });
    } finally {
      checking = false;
      if (busyButton) {
        active.disabled = false;
        active.textContent = previous;
        if (reset) describe();
      }
    }
  }
  const control = (label, name, id) => button(label, () => action({ action: name, id }));
  function following() {
    const heading = element("h3", "Following · " + data.entries.length);
    if (data.removedCount) heading.append(" ", control("Restore defaults (" + data.removedCount + ")", "restore"));
    list.append(heading);
    if (!data.entries.length) list.append(element("p", "Explore Discover or paste a profile above.", "muted"));
    for (const p of data.entries) {
      const type = p.feed ? "Public feed" : p.type === "post" ? "Single post" : "Link only";
      const details = [networkLabel(p), p.kind === "company" ? "Company" : "Creator", type, p.muted ? "Muted" : ""].filter(Boolean);
      const test = { input: p.url, network: p.network, kind: p.kind };
      const actions = [
        button("Test", () => action({ ...test, action: "test" })),
        ...(!p.feed && p.type === "profile" && (p.network === "bluesky" || (p.network === "youtube" && p.channelId))
          ? [button("Connect feed", () => action({ ...test, label:p.name, action:"add" }))] : []),
        control(p.muted ? "Enable" : "Mute", p.muted ? "enable" : "mute", p.id),
        control("Remove", "remove", p.id),
      ];
      const error = data.errors?.[p.id] || data.videoHealth?.find(h=>h.kind===p.kind)?.errorByChannel?.[p.id];
      const row = card(p.name, p.url, details.join(" · "), !p.muted && error ? "Unavailable · " + error :
        (p.handle !== p.name ? p.handle : ""), actions);
      if (p.muted) row.classList.add("is-muted");
      list.append(row);
    }
  }
  const discovery = { language:"", network:"", mode:"" };
  function discover() {
    const title = element("h3", "Recommended creators");
    const filters = element("div", "", "discovery-filters");
    const results = element("div");
    const count = element("p", "", "muted");
    count.setAttribute("role","status");
    list.append(title, element("p", "Profiles checked " + REVIEWED +
      ". A feed can be unavailable even when the profile link works.", "muted"), filters, count, results);
    const candidates = RECOMMENDATIONS.map(rec => ({
      rec, parsed:resolveCatalog(parseProfile(rec.url, undefined, rec.kind), data.channels),
    }));
    const networks = [...new Set(candidates.map(item=>item.parsed.network))];
    function picker(key, label, options) {
      const select = element("select");
      select.id = "discover-" + key;
      select.setAttribute("aria-label",label);
      select.add(new Option(label,""));
      for (const [id, text] of options) select.add(new Option(text,id));
      select.value = discovery[key];
      select.onchange = () => { discovery[key] = select.value; renderMatches(); };
      filters.append(select);
    }
    picker("language", "All languages", [["EN","English"],["PT-BR","Português (Brasil)"]]);
    picker("network", "All networks", networks.map(k=>[k, NETWORKS[k].label]));
    picker("mode", "All options", [["feed","Public feed"],["link","Link only"],["archive","Archive"]]);
    function renderMatches() {
      results.replaceChildren();
      for (const {rec,parsed} of candidates) {
        const mode = rec.archive ? "archive" : parsed.network === "bluesky" || parsed.channelId ? "feed" : "link";
        if ((discovery.language && discovery.language !== rec.language) ||
            (discovery.network && discovery.network !== parsed.network) ||
            (discovery.mode && discovery.mode !== mode)) continue;
        const saved = data.entries.find(p => p.id === parsed.id);
        const options = { input:rec.url, network:parsed.network, label:rec.name, kind:rec.kind || "creator" };
        const actions = [];
        if (saved?.muted) actions.push(control("Enable","enable",saved.id));
        else if (saved?.feed) actions.push(element("span","Following","source-kicker"));
        else {
          if (mode === "feed") {
            actions.push(button("Test", () => action({ ...options, action:"test" })),
              button(saved ? "Connect feed" : "Follow", () => action({ ...options, action:"add" }), true));
          }
          if (saved) actions.push(element("span","Link saved","source-kicker"));
          else actions.push(button(rec.archive ? "Save archive" : "Save link",
            () => action({ ...options, action:"link" }), mode !== "feed"));
        }
        const type = mode === "feed" ? "Public feed" : rec.archive ? "Archive" : "Link only";
        const details = [networkLabel(parsed), rec.language, type, rec.kind === "company" && "Organization"].filter(Boolean);
        const row = card(rec.name, rec.url, details.join(" · "), rec.reason, actions);
        if (rec.evidence) row.firstElementChild.append(link("Official site",rec.evidence));
        results.append(row);
      }
      count.textContent = results.childElementCount + " of " + candidates.length + " recommendations";
    }
    renderMatches();
  }
  function feeds() {
    list.append(element("h3", "News feeds"), element("p", "Muted sources are skipped on refresh and hidden from news and picks. Dates are shown in local time.", "muted"));
    for (const f of data.feeds) {
      const check = data.health?.find(h => h.source === f.source);
      const muted = data.mutedFeeds.includes(f.source);
      const result = check ? (check.error ? "Unavailable · " + check.error : check.count + " items · latest " + date(check.latest)) +
        " · checked " + date(check.checkedAt) : "Awaiting first refresh";
      list.append(card(f.source, f.url, ["", "Primary", "Press", "Community"][f.tier],
        muted ? "Muted" : result, [control(muted ? "Enable" : "Mute", muted ? "feedOn" : "feedOff", f.source)]));
    }
  }
  function labs() {
    list.append(element("h3", "Frontier labs"), element("p", "Reviewed " + REVIEWED + " · Choose which teams appear under My labs. All labs also shows unmapped configurations.", "muted"));
    for (const lab of LABS) {
      const enabled = data.labs.includes(lab.name);
      list.append(card(lab.name, lab.url, enabled ? "My labs" : "Available", lab.focus,
        [control(enabled ? "Exclude" : "Include", enabled ? "labOff" : "labOn", lab.name)]));
    }
  }
  async function local(endpoint = "", body) {
    clearTimeout(localTimer);
    try {
      const result = await request("/api/local-ai" + endpoint, body ? {
        method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body),
      } : {});
      if (section !== "local") return;
      const { state, hardware, model, profiles, progress, recommendedProfile, runtimeBytes, error } = result;
      const busy = ["downloading","verifying","starting","stopping","importing"].includes(state);
      const title = model ? model.name + " · " + state : "Basic curation · " + state;
      list.replaceChildren(element("h3", title), element("p",
        hardware.memoryGB + " GiB RAM · " + hardware.platform + " " + hardware.arch + " · CPU only. " +
        (android ? "Import a matching GGUF using the system file picker. Only a verified private copy is used." :
          "Setup downloads the selected GGUF and CPU runtime if missing. Files are verified with SHA-256."), "muted"));
      if (!hardware.supported) list.append(element("p","This architecture supports basic curation only.","source-warning"));
      if (!recommendedProfile) list.append(element("p","Low memory. Basic curation is recommended.","muted"));
      if (error) list.append(element("p", error.message, "source-warning"));
      if (busy) {
        if (progress) list.append(element("p", progress.phase + " · " + mb(progress.downloadedBytes) + " of " + mb(progress.totalBytes)));
        if (!android) list.append(button("Cancel setup", () => local("/cancel", {})));
        localTimer = setTimeout(() => local(), 1000);
      } else if (result.installed || state === "ready") {
        list.append(button(state === "ready" ? "Pause AI · keep files" : "Start installed AI",
          () => local(state === "ready" ? "/pause" : "/resume", {})));
      }
      for (const p of profiles) {
        const label = android ? "Import GGUF" : "Set up · up to " + mb(p.bytes + (runtimeBytes || 0)) + (runtimeBytes ? "" : " + runtime");
        const setup = button(label, () => local("/setup", { profile:p.id, download:!android }), p.id === recommendedProfile);
        setup.disabled = busy || !hardware.supported || p.minRam > result.capability.ramBytes || (model?.id === p.modelId && state === "ready");
        const meta = [p.id === recommendedProfile ? "Recommended" : "", p.quantization, mb(p.bytes),
          "≥ " + p.minRam / 1024 ** 3 + " GiB RAM", p.license].filter(Boolean);
        const row = card(p.name, p.source, meta.join(" · "), p.usage + (android ? " File · " + p.file : ""), [setup]);
        if (android && p.fileUrl) {
          const details = element("details");
          details.append(element("summary", "File and checksum"),
            link("View exact GGUF on Hugging Face", p.fileUrl), element("p", "SHA-256 · " + p.sha256));
          row.firstElementChild.append(details);
        }
        list.append(row);
      }
      if (!busy) localChanged();
    } catch (error) { report(error); }
  }
  const links = byId("link-list");
  const addLinks = byId("add-links");
  let reviewed = null;
  function transfer() {
    reviewed = null;
    addLinks.disabled = true;
    list.replaceChildren();
  }
  links.addEventListener("input", () => { transfer(); tell(""); });
  byId("show-links").onclick = () => {
    if (!data) return;
    transfer();
    links.value = exportLinks(data.entries);
    links.focus();
    links.select();
    tell("Enabled links selected for copying. No settings, keys or chat history included.");
  };
  byId("review-links").onclick = () => {
    if (!data) return;
    transfer();
    try {
      const {items,duplicates} = reviewLinks(links.value,data.channels,data.entries);
      tell(items.length + (items.length === 1 ? " new bookmark · " : " new bookmarks · ") + duplicates + " already saved or repeated.");
      for (const p of items) list.append(card(p.name,p.url,networkLabel(p) + " · " + p.kind,p.url));
      reviewed = links.value;
      addLinks.disabled = !items.length;
    } catch (error) { report(error); }
  };
  addLinks.onclick = () => {
    if (reviewed !== links.value || !reviewed) return;
    action({action:"importLinks",input:reviewed});
  };
  function render() {
    form.hidden = section !== "following";
    byId("link-transfer").hidden = section !== "transfer";
    if (!form.hidden) describe();
    document.querySelectorAll("[data-library]").forEach(node => {
      node.setAttribute("aria-pressed", String(section === node.dataset.library));
      node.classList.toggle("active", section === node.dataset.library);
    });
    if (!data) return;
    byId("library-alert").textContent = data.error || "";
    byId("library-auto").replaceChildren(element("span", data.automatic ? "Automatic source refresh is on" : "Manual refresh only"),
      control(data.automatic ? "Pause refresh" : "Resume refresh", data.automatic ? "pause" : "resume"));
    list.replaceChildren();
    clearTimeout(localTimer);
    if (section === "local") { void local(); return; }
    ({ following, discover, feeds, labs, transfer })[section]();
  }
  function select(name) {
    section = name;
    tell("");
    render();
  }
  byId("library-nav").addEventListener("click", event => {
    const name = event.target.closest("[data-library]")?.dataset.library;
    if (name) select(name);
  });
  async function load() {
    const id = ++generation;
    try {
      const result = await request("/api/library");
      if (id === generation) { data = result; render(); }
    } catch (error) { report(error); }
    return data;
  }
  function media(kind, videos, selected, query) {
    const enabled = (data?.entries ?? []).filter(p => p.kind === kind && !p.muted);
    const profiles = new Map(enabled.map(p => [p.id, p]));
    const timeline = [];
    for (const video of videos) {
      try {
        const post = parseProfile(video.link);
        if (post.network !== "youtube" || post.type !== "post") continue;
        const legacy = !video.channelId && video.channelHandle ? enabled.find(p =>
          p.network === "youtube" && p.handle.replace(/^@/,"").toLowerCase() === video.channelHandle.replace(/^@/,"").toLowerCase()) : null;
        const authorId = video.authorId || legacy?.id || "youtube:" + video.channelId;
        const author = profiles.get(authorId);
        if (!author || !author.feed) continue;
        timeline.push({ ...post, name:video.title, author:author.name, authorId, handle:author.handle, publishedAt:video.publishedAt });
      } catch { /* ignore old unsafe URLs */ }
    }
    for (const post of data?.posts ?? []) {
      const author = profiles.get(post.authorId);
      if (author) timeline.push({ ...author, type:"post", name:post.text, author:author.name, publishedAt:post.publishedAt, url:post.url });
    }
    const shown = enabled.filter(p=>!selected || p.network === selected);
    const pinned = shown.filter(p=>!p.feed);
    const byChannel = data?.videoHealth?.find(h=>h.kind===kind)?.errorByChannel ?? {};
    const failures = shown.filter(p=>p.feed && (byChannel[p.id] || data?.errors?.[p.id]));
    const fallback = shown.filter(p=>p.feed && !timeline.some(item=>item.authorId === p.id))
      .map(p=>({...p,note:byChannel[p.id] || data?.errors?.[p.id] || "No recent posts saved"}));
    const entries = [...pinned, ...timeline.sort((a,b) => b.publishedAt.localeCompare(a.publishedAt)), ...fallback]
      .filter(p=>(!selected || p.network === selected) &&
        (!query || [p.name,p.author,p.handle,p.url].join(" ").toLocaleLowerCase().includes(query)));
    return {
      entries,
      note: (failures.length ? failures.length + " feed(s) unavailable · saved items and channel links shown. See Sources for details. " : "") +
        (android ? "Links open in your browser." : "Players connect to the provider only when loaded. The provider can see your IP address."),
      render: p => card(p.name, p.url, [networkLabel(p), p.author || p.handle, p.publishedAt ? date(p.publishedAt) :
        p.type === "post" ? "Saved post" : "Profile link"].filter(Boolean).join(" · "), p.note || "", preview(p, android)),
    };
  }
  return { select, load, media, get data() { return data; } };
}
