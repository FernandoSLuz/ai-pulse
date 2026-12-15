export const AA_URL = "https://artificialanalysis.ai/leaderboards/models";
export const AA_METHOD = "https://artificialanalysis.ai/methodology/intelligence-benchmarking";
export const AA_API_DOCS = "https://artificialanalysis.ai/data-api/docs/reference";

// The official v2 Free API reports indices in points. A missing index is not
// zero. Individual benchmark results require a different access tier.
export const CAPABILITIES = [
  { key: "coding", label: "Coding" },
  { key: "agentic", label: "Agentic" },
  { key: "finance_and_accounting", label: "Finance and accounting" },
  { key: "strategy_and_ops", label: "Strategy and operations" },
  { key: "legal", label: "Legal" },
  { key: "healthcare_and_medical", label: "Healthcare and medical" },
  { key: "engineering", label: "Engineering" },
  { key: "economics", label: "Economics" },
] as const;

// These are outbound references only. Do not scrape or embed site tables.
export const REFERENCE_TESTS = [
  { key: "frontiercode-2-0", label: "FrontierCode-AA 2.0", description: "Repository tasks graded with tests and a weighted rubric. Three attempts per task under Stirrup." },
  { key: "terminalbench-4-1", label: "Terminal-Bench 4.1", description: "66 terminal tasks under mini-swe-agent. Pass@1 averaged over three runs per task." },
  { key: "automationbench-aa", label: "AutomationBench-AA", description: "657 tasks across six business domains using simulated applications." },
  { key: "hle-diamond", label: "HLE-Diamond", description: "1,000 reasoning and knowledge questions without tools. Judge-graded accuracy on the Diamond subset." },
  { key: "terminal-bench-science", label: "Terminal-Bench-Science 0.1", description: "Scientific tasks under mini-swe-agent. Pass@1 averaged over three runs per task." },
  { key: "mmmu-pro", label: "MMMU-Pro", description: "Multimodal understanding across academic subjects." },
] as const;

export function modelUrl(slug: string): string {
  return "https://artificialanalysis.ai/models/" + encodeURIComponent(slug.split("~")[0]);
}
