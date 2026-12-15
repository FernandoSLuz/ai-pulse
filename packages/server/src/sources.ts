import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defaults, includedProfiles, library, validateSources, type Sources, type Preferences } from "./shared/curation.js";
import { getMeta, setMeta, getYouTubeUserChannels } from "./db.js";

let last: Sources | undefined;
let lastText = "";
let problem: string | null = null;
export function sources(): Sources {
  try {
    const dir = process.env.AI_PULSE_RESOURCE_DIR ?? fileURLToPath(new URL("../", import.meta.url));
    const text = readFileSync(path.join(dir, "config", "sources.json"), "utf8");
    if (text !== lastText || !last) {
      last = validateSources(JSON.parse(text));
      lastText = text;
    }
    problem = null;
    return last;
  } catch {
    if (!problem) console.warn("[Sources] Invalid sources.json. Keeping last valid configuration.");
    problem = "Invalid source configuration. Check sources.json.";
    return last ?? { feeds: [], youtubeChannels: [], companyChannels: [] };
  }
}
export function configurationError() { return problem; }
export function preferences(): Preferences {
  const saved = getMeta("library_v1");
  return saved ? { ...defaults(), ...JSON.parse(saved) } : defaults();
}
export function writePreferences(value: Preferences) { setMeta("library_v1", JSON.stringify(value)); }
export function included() { return includedProfiles(sources(), getYouTubeUserChannels()); }
export function profiles() {
  const config = sources();
  const defaults = new Set([...config.youtubeChannels, ...config.companyChannels].map(ch => ch.channelId));
  return library(included(), preferences()).map(p => ({ ...p, custom: !p.channelId || !defaults.has(p.channelId) }));
}
