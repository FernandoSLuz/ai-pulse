import type { NewsItem } from "../types.js";
import { normalizeUrl, storyKey } from "./urls.js";

const KEYWORDS = [
  "fable", "grok", "gpt", "claude", "gemini", "llama", "deepseek", "mistral", "qwen",
  "release", "benchmark", "leaderboard", "sota", "model", "opus", "sonnet", "api",
  "anthropic", "openai", "agent", "reasoning", "frontier",
];

const RELEASE_WORDS = ["release", "launch", "announce", "introducing", "available", "drop", "unveil"];
const BENCHMARK_WORDS = ["benchmark", "leaderboard", "sota", "eval", "score", "arena"];

export function stripHtml(text: string): string {
  return text
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titleTokens(title: string): Set<string> {
  return new Set(
    normalizeTitle(title)
      .split(" ")
      .filter((t) => t.length > 2 || t === "up" || t === "no" || /^\d+$/.test(t)),
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

function contradictoryTitles(a: Set<string>, b: Set<string>): boolean {
  const positive = ["up", "increase", "increases", "improves", "wins", "passes", "beats", "gain"];
  const negative = ["down", "decrease", "decreases", "drops", "loses", "fails", "decline", "cuts"];
  const has = (set: Set<string>, words: string[]) => words.some((w) => set.has(w));
  return (has(a, positive) && has(b, negative)) || (has(a, negative) && has(b, positive));
}

function numericTokens(tokens: Set<string>): Set<string> {
  return new Set([...tokens].filter((t) => /^\d+(?:\.\d+)?$/.test(t)));
}

export function hasAiSubject(title: string, summary: string): boolean {
  const text = `${title} ${summary}`;
  return /\bIA\b/.test(text) || /\b(ai|a\.i\.|artificial intelligence|machine learning|llm|language model|foundation model|generative|openai|anthropic|deepmind|gemini|claude|gpt|llama|deepseek|mistral|qwen|xai|grok|copilot|embeddinggemma|gemma|inteligência artificial|aprendizado de máquina|agentes de ia|modelos de linguagem|llms|kimi|moonshot ai|minimax|z\.ai|glm|muse spark|muse wonder|inkling|n[eê]ural networks?|llama\.cpp|transformers?|multimodal|agentic|image generation)(?:[- ]?\d+)?\b/i.test(text);
}

export function scoreRelevance(title: string, summary: string): { score: number; category: string } {
  if (!hasAiSubject(title, summary)) return { score: 30, category: "general" };
  const text = `${title} ${summary}`.toLowerCase();
  let score = 30;
  let category = "general";

  for (const kw of KEYWORDS) {
    if (new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\\]\\]/g, "\\$&")}\\b`, "i").test(text)) score += 8;
  }
  if (/\b(lan[çc]a|lan[çc]amento|anuncia|estreia|dispon[ií]vel|lan[çc]ou)\b/i.test(text) || RELEASE_WORDS.some((w) => new RegExp(`\\b${w}(?:s|es)?\\b`, "i").test(text))) {
    score += 20;
    category = "releases";
  }
  if (/\b(avalia[çc][aã]o|desempenho|placar)\b/i.test(text) || BENCHMARK_WORDS.some((w) => new RegExp(`\\b${w}\\b`, "i").test(text))) {
    score += 15;
    category = "benchmarks";
  }
  if (/\b(anthropic|openai|google|xai|deepmind|meta ai|deepseek|qwen|moonshot|minimax|mistral|z\.ai|thinking machines)\b/i.test(text)) {
    score += 10;
    category = category === "general" ? "labs" : category;
  }

  return { score: Math.min(score, 100), category };
}

const identity = (value: string) => (value.toLowerCase().match(/\b(?:gpt|gemini|claude|opus|sonnet|haiku|fable|astra|luna|sol|qwen|deepseek|mistral|grok|llama|kimi|glm|minimax|gemma|pro|flash|mini|nano|ultra|turbo|neon|carbon|hydrogen|not|never|não|sem)\b|\d+(?:[.]\d+)+/gi) ?? []).sort().join(" ");

const CLUSTER_WINDOW_MS = 48 * 60 * 60 * 1000;
const SIMILARITY_THRESHOLD = 0.55;

/** Keep one story per near-duplicate cluster: lowest tier, then highest score, then earliest. */
export function dedupeByCredibility(items: NewsItem[]): NewsItem[] {
  const sorted = [...items].sort(
    (a, b) =>
      (a.tier ?? 99) - (b.tier ?? 99) ||
      b.relevanceScore - a.relevanceScore ||
      new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime(),
  );

  const kept: NewsItem[] = [];
  const keptTokens: Set<string>[] = [];
  const keptTimes: number[] = [];
  const identities: string[] = [];
  const keptUrls = new Set<string>();

  for (const item of sorted) {
    const normLink = storyKey(item.link);
    if (!normLink) continue;
    if (keptUrls.has(normLink)) continue;

    // News aggregators append the publisher. Keep it visible for attribution,
    // but ignore the suffix when matching the original headline.
    const title = item.source.endsWith(" (press)") ? item.title.replace(/ - [^\n]{1,60}$/, "") : item.title;
    const tokens = titleTokens(title);
    const t = new Date(item.publishedAt).getTime();
    let duplicate = false;
    const identityKey = identity(title);

    for (let i = 0; i < kept.length; i++) {
      if (identityKey !== identities[i] || Math.abs(t - keptTimes[i]) > CLUSTER_WINDOW_MS) continue;
      if (contradictoryTitles(tokens, keptTokens[i])) continue;
      const numbers = numericTokens(tokens);
      const keptNumbers = numericTokens(keptTokens[i]);
      if (numbers.size !== keptNumbers.size || [...numbers].some((n) => !keptNumbers.has(n))) continue;
      if (jaccard(tokens, keptTokens[i]) >= SIMILARITY_THRESHOLD) {
        duplicate = true;
        break;
      }
    }

    if (duplicate) continue;

    const clusterId = item.clusterId ?? item.id;
    kept.push({ ...item, link: normalizeUrl(item.link), clusterId });
    keptTokens.push(tokens);
    keptTimes.push(t);
    identities.push(identityKey);
    if (normLink) keptUrls.add(normLink);
  }

  return kept.sort(
    (a, b) =>
      b.relevanceScore - a.relevanceScore ||
      new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime(),
  );
}


export interface StoryInput { title: string; summary: string; link: string; date: string }
export function storyFrom(input: StoryInput, source: string, tier: number, now = Date.now()): NewsItem | null {
  const title = stripHtml(input.title.slice(0, 2000)).slice(0, 500);
  const summary = stripHtml(input.summary.slice(0, 4000)).slice(0, 300);
  const link = normalizeUrl(input.link);
  const published = Date.parse(input.date);
  if (!title || !link || !hasAiSubject(title, summary) || !Number.isFinite(published) ||
      published > now + 300000 || published < now - 90 * 86400000) return null;
  const { score, category } = scoreRelevance(title, summary);
  return { id: storyKey(link), title, link, source, publishedAt: new Date(published).toISOString(),
    summary: normalizeTitle(title) === normalizeTitle(summary) ? "" : summary, relevanceScore: score, category, tier };
}
