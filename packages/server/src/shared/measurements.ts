import type { ModelRecord } from "../types.js";
import { LIVE_ROOT, type PublicBoard } from "./livebench.js";
import { AA_URL } from "./aa.js";

export const LB_PREFIX = "livebench~";
export const liveModel = (m?: Pick<ModelRecord,"slug">) => Boolean(m?.slug.startsWith(LB_PREFIX));
export const indexLabel = (m?: Pick<ModelRecord,"slug">) => liveModel(m) ? "LiveBench weighted score" : "AA Intelligence Index";
export const evidenceUrl = (m?: Pick<ModelRecord,"slug">) => liveModel(m) ? LIVE_ROOT : AA_URL;

// Only label recognized model families. Keep the source configuration ID intact,
// including effort, date suffixes and quantization. No fuzzy joins to pricing.
const families: [RegExp,string][] = [
  [/^claude-/,"Anthropic"], [/^gpt-/,"OpenAI"], [/^(gemini|gemma)-/,"Google DeepMind"],
  [/^deepseek-/,"DeepSeek"], [/^qwen\d/,"Qwen"], [/^glm-/,"Z.ai"], [/^grok-/,"xAI"],
  [/^inkling(?:-|$)/,"Thinking Machines"], [/^kimi-/,"Moonshot AI"], [/^muse-/,"Meta"],
  [/^minimax-/,"MiniMax"], [/^mistral-/,"Mistral AI"], [/^nemotron-/,"NVIDIA"],
  [/^ergo-/, "Amazon"], [/^smaug-nemotron-/, "Abacus.AI"],
  [/^mimo-/,"Xiaomi"], [/^step-/,"StepFun"],
];

export function liveCreator(id: string): string {
  return families.find(([pattern]) => pattern.test(id.toLowerCase()))?.[1] ?? "Unmapped";
}

export function liveModels(board: PublicBoard): ModelRecord[] {
  if (board.id !== "livebench" || !board.fetchedAt || !board.sourceVersion) throw new Error("Missing LiveBench source metadata");
  const models: ModelRecord[] = [];
  for (const row of board.rows) {
    if (row.score === null || row.warning) continue;
    if (row.id.length > 220 || /[\u0000-\u001f\u007f]/.test(row.id)) throw new Error("Invalid LiveBench model ID");
    const evaluations: Record<string,number> = {};
    for (const [suite,value] of Object.entries(row.values)) if (value !== null) evaluations[suite] = value;
    models.push({
      slug: LB_PREFIX + encodeURIComponent(row.id), name:row.name, creator:liveCreator(row.id),
      indexVersion:"LiveBench 2.0 · " + board.sourceVersion, intelligence:row.score, evaluations,
      coding:evaluations.Coding ?? 0, math:0,
      priceInput:null, priceOutput:null, priceBlended:null, speed:0, latency:0,
      accessibility:"Unknown", accessibilityScore:0, license:null, licenseUrl:null, weightsUrl:null, priceSourceUrl:null,
      fetchedAt:board.fetchedAt, url:LIVE_ROOT,
    });
  }
  if (!models.length) throw new Error("No complete LiveBench configurations");
  return models.sort((a,b) => b.intelligence - a.intelligence);
}
