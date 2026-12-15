import { parseProfile, type Channel, type Profile } from "./social.js";
import { resolveCatalog, saveProfile, library, type Preferences } from "./curation.js";

// Deliberately portable text. Only canonical public links, labels and the
// destination collection are copied. No feed subscriptions or private settings.
export function exportLinks(entries: (Profile & {muted?:boolean})[]): string {
  const links = entries.filter(p => !p.muted).map(p => ({
    url:parseProfile(p.url).url, kind:p.kind, name:p.name.slice(0,80),
  }));
  return JSON.stringify(links, null, 2);
}

export function reviewLinks(text: string, channels: Channel[], existing: Profile[]) {
  if (typeof text !== "string" || !text.trim() || new TextEncoder().encode(text).length > 48000) {
    throw new Error("Enter up to 48 KB of links.");
  }
  let rows: unknown;
  try {
    rows = text.trim().startsWith("[") ? JSON.parse(text) :
      text.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(url => ({url,kind:"creator"}));
  } catch { throw new Error("Invalid list. Paste the exported JSON or one profile URL per line."); }
  if (!Array.isArray(rows) || !rows.length || rows.length > 150) throw new Error("Use a list of 1–150 addresses.");
  const seen = new Set(existing.map(p=>p.id));
  const items: Profile[] = [];
  let duplicates = 0;
  for (const [i,row] of rows.entries()) {
    if (!row || typeof row.url !== "string" || !/^https:\/\//i.test(row.url) ||
        !["creator","company"].includes(row.kind) ||
        (row.name !== undefined && (typeof row.name !== "string" || row.name.length>80 || /[\u0000-\u001f]/.test(row.name))) ||
        Object.keys(row).some(k=>!["url","kind","name"].includes(k))) throw new Error("Invalid entry " + (i+1) + ".");
    const profile = resolveCatalog(parseProfile(row.url,undefined,row.kind), channels);
    if (seen.has(profile.id)) { duplicates++; continue; }
    seen.add(profile.id);
    items.push({...profile,name:row.name?.trim() || profile.name,feed:null});
  }
  return {items,duplicates};
}

export function importLinks(text: string, channels: Channel[], included: Profile[], prefs: Preferences): Preferences {
  const review = reviewLinks(text, channels, library(included, prefs));
  if (!review.items.length) throw new Error("All links are already saved.");
  // Build the whole update before committing. If any entry fails, save nothing.
  return review.items.reduce((next,p)=>saveProfile(next,included,p), prefs);
}
