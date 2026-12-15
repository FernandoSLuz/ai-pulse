import { getLocalAIStatus } from "../local-ai/index.js";
import {
  buildAnalystPrompt,
  buildRulesBriefing,
  readBallot,
  usefulVotes,
  buildBatchedAiPickPrompt,
  combinePicks,
} from "./prompts.js";
import { routeLlmJson, getAnalystStatus, type AnalystEnv, type LlmResult } from "./llm-router.js";
import { findUpgradeCandidates } from "../my-stack.js";
import {
  getLatestBriefing,
  getMyStack,
  saveBriefing,
  getNews,
  clearAiPicksForPeriod,
  setAiPicks,
  setMeta,
  getMeta,
} from "../db.js";
import type { AnalystBriefing, ChangeEvent, ModelRecord, NewsItem, NewsPeriod } from "../types.js";

export type { AnalystEnv } from "./llm-router.js";
export { getAnalystStatus } from "./llm-router.js";

interface BriefingContext {
  newModelSlugs: string[];
  leaderChanges: string[];
  topNews: NewsItem[];
  models: ModelRecord[];
}

export interface AnalystOutcome {
  source: AnalystBriefing["analystSource"];
  model: string | null;
  degraded: boolean;
  at: string;
}

/**
 * Record which provider (if any) served the last curation so the UI can show
 * whether AI curation is healthy or degraded to deterministic rules.
 */
function recordOutcome(result: LlmResult | null): void {
  const outcome: AnalystOutcome = {
    source: result?.provider ?? "rules",
    model: result?.model ?? null,
    degraded: result === null && ["ready", "degraded", "error"].includes(getLocalAIStatus().state),
    at: new Date().toISOString(),
  };
  setMeta("analyst_last_outcome", JSON.stringify(outcome));
}

export function getAnalystOutcome(): AnalystOutcome | null {
  const raw = getMeta("analyst_last_outcome");
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AnalystOutcome;
  } catch {
    return null;
  }
}

export async function generateBriefing(
  context: BriefingContext,
  env: AnalystEnv,
): Promise<AnalystBriefing> {
  const profile = getMyStack();
  const topModels = context.models.slice(0, 10);
  const upgradeCandidates = findUpgradeCandidates(context.models, profile);

  const promptContext = {
    diff: {
      newModelSlugs: context.newModelSlugs,
      leaderChanges: context.leaderChanges,
      topNews: context.topNews.slice(0, 5).map((n, i) => ({
        id: `n${i + 1}`,
        title: n.title,
        source: n.source,
        score: n.relevanceScore,
      })),
    },
    topModels,
    profile,
    upgradeCandidates,
  };

  const llm = promptContext.diff.topNews.length ? await routeLlmJson(buildAnalystPrompt(promptContext), env) : null;
  const rules = buildRulesBriefing(promptContext);
  const data: Record<string, unknown> = llm?.data && typeof llm.data === "object"
    ? (llm.data as Record<string, unknown>)
    : (rules as unknown as Record<string, unknown>);
  const newsById = new Map(context.topNews.slice(0,5).map((n, i) => [`n${i + 1}`, n]));
  const selectedHeadline = typeof data.headlineNewsId === "string" ? newsById.get(data.headlineNewsId) : undefined;
  const selectedBreaking = Array.isArray(data.breakingNewsIds)
    ? [...new Set(data.breakingNewsIds)].filter((id): id is string => typeof id === "string").map((id) => newsById.get(id)).filter((n): n is NewsItem => Boolean(n) && n !== selectedHeadline).slice(0, 3)
    : [];

  const accepted = llm && (selectedHeadline || selectedBreaking.length > 0) ? llm : null;
  recordOutcome(accepted);
  return saveBriefing({
    headline: selectedHeadline ? `${selectedHeadline.title} (${selectedHeadline.source})` : rules.headline,
    breaking: selectedBreaking.length ? selectedBreaking.map((n) => `${n.title} (${n.source})`) :
      rules.breaking.filter(title => !selectedHeadline || title !== `${selectedHeadline.title} (${selectedHeadline.source})`),
    watchList: rules.watchList,
    newModels: rules.newModels,
    yourStack: rules.yourStack,
    upgradeSuggestion: rules.upgradeSuggestion,
    upgradeSlug: rules.upgradeSlug,
    analystSource: accepted?.provider ?? "rules",
    createdAt: new Date().toISOString(),
  });
}

export async function curateAiPicks(period: NewsPeriod, env: AnalystEnv): Promise<NewsItem[]> {
  return (await curateAiPicksAllPeriods([period], env))[period];
}

/** One local call for all periods. Only original titles and URLs reach readers. */
export async function curateAiPicksAllPeriods(
  periods: NewsPeriod[],
  env: AnalystEnv,
): Promise<Record<string, NewsItem[]>> {
  const aliases = new Map<string, string>();
  const groups = Object.fromEntries(periods.map(period => {
    const top = getNews(40, "all", period, "all")
      .sort((a, b) => b.relevanceScore - a.relevanceScore).slice(0, 20);
    return [period, top.map(n => {
      const id = aliases.get(n.id) ?? "n" + (aliases.size + 1);
      aliases.set(n.id, id);
      return { id, title: n.title, source: n.source, score: n.relevanceScore };
    })];
  }));
  // The 0.8B model missed all eight positives in our 20-item stress case.
  // Give it a small cross-section. Rules still evaluate the full news windows.
  const compact = ["compact", "light"].includes(getLocalAIStatus().profile);
  const ballot = buildBatchedAiPickPrompt(groups, compact ? 4 : 20);
  const llm = ballot.ids.length ? await routeLlmJson(ballot, env) : null;
  const votes = usefulVotes(readBallot(llm?.data, ballot), ballot);
  recordOutcome(votes ? llm : null);
  const selected = votes ? new Set([...aliases].filter(([, id]) => votes.has(id)).map(([real]) => real)) : null;
  const byPeriod: Record<string, NewsItem[]> = {};

  for (const period of periods) {
    // Re-read after inference in case a feed was muted or the window moved.
    const current = getNews(40, "all", period, "all").sort((a, b) => b.relevanceScore - a.relevanceScore);
    const picks = combinePicks(current, selected);
    clearAiPicksForPeriod(period);
    setAiPicks(picks.map(pick => ({ ...pick, period })));
    byPeriod[period] = getNews(20, "all", period, "ai_pick");
  }
  return byPeriod;
}

export function shouldRunAnalyst(event: ChangeEvent): boolean {
  return ["new_model", "leader_change", "high_news", "manual"].includes(event.type);
}

export function getCachedBriefing(): AnalystBriefing | null {
  return getLatestBriefing();
}
