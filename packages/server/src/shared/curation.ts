import { channelProfile, type Channel, type Kind, type Profile } from "./social.js";
import { webUrl } from "./urls.js";

export const REVIEWED = "2026-12-15";
export const LABS = [
  { name: "OpenAI", match: ["OpenAI"], url: "https://openai.com/news/", focus: "General reasoning, agents and coding" },
  { name: "Anthropic", match: ["Anthropic"], url: "https://www.anthropic.com/news", focus: "Coding, tool use and safety research" },
  { name: "Google DeepMind", match: ["Google", "Google DeepMind"], url: "https://deepmind.google/models/", focus: "Multimodal systems and science" },
  { name: "Meta", match: ["Meta","Meta AI"], url: "https://ai.meta.com/", focus: "Muse and open-weight research" },
  { name: "DeepSeek", match: ["DeepSeek"], url: "https://api-docs.deepseek.com/updates/", focus: "Efficient reasoning and open weights" },
  { name: "Qwen · Alibaba", match: ["Alibaba","Qwen"], url: "https://huggingface.co/Qwen", focus: "Multilingual and local model families" },
  { name: "Moonshot AI", match: ["Kimi","Moonshot AI","Moonshot"], url: "https://huggingface.co/moonshotai", focus: "Kimi, long context and agents" },
  { name: "Z.ai", match: ["Z AI","Z.ai","Zhipu AI"], url: "https://huggingface.co/zai-org", focus: "GLM and agentic coding" },
  { name: "MiniMax", match: ["MiniMax"], url: "https://www.minimax.io/news", focus: "Long-running tasks and multimodal work" },
  { name: "xAI", match: ["xAI","SpaceXAI"], url: "https://x.ai/news", focus: "Grok, reasoning and tools" },
  { name: "Mistral AI", match: ["Mistral","Mistral AI"], url: "https://mistral.ai/news", focus: "Efficient European and deployable models" },
  { name: "NVIDIA", match: ["NVIDIA"], url:"https://huggingface.co/nvidia", focus:"Nemotron models and efficient inference" },
  { name: "Xiaomi", match: ["Xiaomi"], url:"https://huggingface.co/XiaomiMiMo", focus:"MiMo and efficient reasoning" },
  { name: "StepFun", match: ["StepFun"], url:"https://huggingface.co/stepfun-ai", focus:"Step reasoning and multimodal models" },
  { name: "Amazon", match: ["Amazon","Amazon Web Services","AWS"], url: "https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html", focus: "Ergo and efficient open-weight models" },
  { name: "Abacus.AI", match: ["Abacus.AI","Abacus AI"], url: "https://huggingface.co/abacusai/Smaug-Nemotron-3.5-NVFP4", focus: "Smaug · agentic fine-tuning of Nemotron" },
  { name: "Thinking Machines", match: ["Thinking Machines","Thinking Machines Lab"], url: "https://thinkingmachines.ai/blog/", focus: "Inkling and interactive systems" },
];

export const RECOMMENDATIONS = [
  { name: "Sebastian Raschka", url: "https://www.youtube.com/@sebastianraschka", reason: "Implements language models, distillation and reasoning step by step.", language: "EN" },
  { name: "Universo Programado", url: "https://www.youtube.com/@UniversoProgramado", reason: "Experimentos visuais com agentes e aprendizado por reforço em português.", language: "PT-BR" },
  { name: "Simon Willison", url: "https://bsky.app/profile/simonwillison.net", reason: "Hands-on model tests, tool releases and prompt injection research.", language: "EN" },
  { name: "Jay Alammar", url: "https://bsky.app/profile/jayalammar.bsky.social", evidence: "https://jalammar.github.io/", reason: "Visual guides to embeddings and transformers. Occasional updates.", language: "EN" },
  { name: "Andrew Ng", url: "https://www.linkedin.com/in/andrewyng/", evidence: "https://www.andrewng.org/", reason: "Practical AI education and industry commentary from the founder of DeepLearning.AI.", language: "EN" },
  { name: "Lilian Weng", url: "https://x.com/lilianweng", evidence: "https://lilianweng.github.io/", reason: "Technical reading on agents, evaluation and safety, with links to research.", language: "EN" },
  { name: "Universo Programado · TikTok", url: "https://www.tiktok.com/@universoprogramado", evidence: "https://www.universoprogramado.com/", reason: "Vídeos curtos em português do criador de experimentos visuais de IA.", language: "PT-BR" },
  { name: "Stanford HAI", url: "https://www.instagram.com/stanfordhai/", evidence: "https://hai.stanford.edu/", reason: "Research communication from the institute behind the AI Index. Open the reports for methods and data.", language: "EN", kind: "company" },
  { name: "Andrej Karpathy · code", url: "https://github.com/karpathy", evidence: "https://karpathy.ai/", reason: "Inspect the code behind educational language models and training experiments.", language: "EN" },
  { name: "Two Minute Papers", url: "https://www.youtube.com/@TwoMinutePapers", reason: "Short visual explanations of papers in graphics and machine learning.", language: "EN" },
  { name: "3Blue1Brown", channelId:"UCYO_jab_esuFRV4b17AJtAw", url:"https://www.youtube.com/@3blue1brown", reason:"Visual lessons on neural networks, transformers and attention. The channel also covers broader mathematics.", language:"EN" },
  { name: "Data Science Academy", channelId:"UCyoi9yYaQRQ2F34wDLosr2A", url:"https://www.youtube.com/@DataScienceAcademy", reason:"Conteúdo em português sobre ciência de dados e aplicações de IA. Escola com cursos e divulgação comercial.", language:"PT-BR", kind:"company" },
  { name: "StatQuest", url: "https://www.youtube.com/@statquest", reason: "Clear walkthroughs of statistics and ML foundations for reading evaluations.", language: "EN" },
  { name: "Latent Space", url: "https://www.youtube.com/@LatentSpacePod", reason: "Interviews with engineers about model training and deployment.", language: "EN" },
  { name: "AI Explained", url: "https://www.youtube.com/@aiexplained-official", reason: "Commentary on releases and tests. Cross-check claims against the original report.", language: "EN" },
  { name: "DeepLearning.AI", channelId:"UCcIXc5mJsHVYTZR1maL5l9w", url: "https://www.youtube.com/@DeepLearningAI", reason: "Applied AI, instruction and workshops from an education company.", language: "EN", kind: "company" },
  { name: "Andrej Karpathy", channelId:"UCXUPKJO5MZQN11PqgIvyuvQ", url: "https://www.youtube.com/@AndrejKarpathy", reason: "Archive · neural network courses and tokenization. No recent uploads at review.", language: "EN", archive: true },
];

export interface Feed { source: string; url: string; tier: number; language?: string }
/** The language of the publisher's feed, without guessing an article's language. */
export function newsSources(feeds: Feed[], filter: string): string[] | null {
  if (!filter) return null;
  if (!filter.startsWith("language:")) return [filter];
  return feeds.filter(feed => feed.language === filter.slice(9)).map(feed => feed.source);
}
export interface Sources { feeds: Feed[]; youtubeChannels: Channel[]; companyChannels: Channel[] }
export function validateSources(input: Sources): Sources {
  if (!input || !Array.isArray(input.feeds) || !Array.isArray(input.youtubeChannels) ||
      !Array.isArray(input.companyChannels)) throw new Error("Invalid source lists");
  const seen = new Set<string>();
  for (const feed of input.feeds) {
    if (!webUrl(feed.url) || typeof feed.source !== "string" || !feed.source.trim() ||
        feed.source.startsWith("language:") || (feed.language != null && !/^[a-z]{2}(?:-[A-Z]{2})?$/.test(feed.language)) ||
        seen.has(feed.source) || seen.has(feed.url) || ![1,2,3].includes(feed.tier)) throw new Error("Invalid or duplicate feed");
    seen.add(feed.source); seen.add(feed.url);
  }
  for (const channel of [...input.youtubeChannels, ...input.companyChannels]) {
    if (typeof channel.name !== "string" || !channel.name.trim() || !/^@?[\w.-]{1,100}$/.test(channel.handle) ||
        !/^UC[\w-]{22}$/.test(channel.channelId) || seen.has(channel.channelId)) throw new Error("Invalid or duplicate channel");
    seen.add(channel.channelId);
  }
  return input;
}

export interface Preferences {
  custom: Profile[];
  muted: string[];
  removed: string[];
  mutedFeeds: string[];
  labs: string[];
  automatic: boolean;
}
export function defaults(): Preferences {
  return { custom: [], muted: [], removed: [], mutedFeeds: [], labs: LABS.map(l => l.name), automatic: true };
}

export function includedProfiles(sources: Sources, legacy: (Channel & {kind: Kind})[] = []): Profile[] {
  return [
    ...sources.youtubeChannels.map(ch => channelProfile(ch, "creator")),
    ...sources.companyChannels.map(ch => channelProfile(ch, "company")),
    ...legacy.map(ch => channelProfile(ch, ch.kind)),
  ];
}

/** Only curated aliases can be resolved without a YouTube Data API key.
 * A custom handle is always useful as a bookmark. For an Atom subscription
 * the user can paste an official channel ID, channel URL or feed URL. */
export function channelDirectory(sources: Sources): Channel[] {
  const extra = RECOMMENDATIONS.flatMap(rec => rec.channelId ? [{
    name: rec.name, channelId: rec.channelId, handle: rec.url.split("@").at(-1)!,
  }] : []);
  return [...sources.youtubeChannels, ...sources.companyChannels, ...extra];
}

export function resolveCatalog(profile: Profile, directory: Channel[]): Profile {
  if (profile.network !== "youtube" || profile.type !== "profile" || profile.channelId) return profile;
  const match = directory.find(channel =>
    "@" + channel.handle.replace(/^@/,"").toLowerCase() === profile.handle.toLowerCase());
  return match ? { ...channelProfile(match, profile.kind), feed:null } : profile;
}

export function library(profiles: Profile[], prefs: Preferences) {
  const known = new Set<string>();
  const entries = [...prefs.custom, ...profiles].filter(item => {
    if (known.has(item.id) || prefs.removed.includes(item.id)) return false;
    known.add(item.id);
    return true;
  });
  return entries.map(item => ({ ...item, muted: prefs.muted.includes(item.id) }));
}

export type Action = "mute" | "enable" | "remove" | "feedOff" | "feedOn" | "labOff" | "labOn" | "pause" | "resume" | "restore";
function toggle(values: string[], id: string, include: boolean) {
  return include ? [...new Set([...values, id])] : values.filter(v => v !== id);
}

export function updatePreferences(prefs: Preferences, action: Action, id: string, sources: Sources, included: Profile[]): Preferences {
  const next = { ...prefs };
  if (action === "pause" || action === "resume") next.automatic = action === "resume";
  else if (action === "feedOff" || action === "feedOn") {
    if (!sources.feeds.some(f => f.source === id)) throw new Error("Unknown feed");
    next.mutedFeeds = toggle(prefs.mutedFeeds, id, action === "feedOff");
  } else if (action === "labOff" || action === "labOn") {
    if (!LABS.some(l => l.name === id)) throw new Error("Unknown lab");
    next.labs = toggle(prefs.labs, id, action === "labOn");
  } else if (action === "restore") {
    next.removed = [];
  } else {
    if (!["mute","enable","remove"].includes(action) ||
        !library(included,prefs).some(p => p.id === id)) throw new Error("Unknown profile or action");
    next.muted = toggle(prefs.muted, id, action === "mute");
    if (action === "remove") {
      next.custom = prefs.custom.filter(p => p.id !== id);
      if (included.some(p => p.id === id)) next.removed = toggle(prefs.removed, id, true);
    }
  }
  return next;
}

export function saveProfile(prefs: Preferences, included: Profile[], profile: Profile): Preferences {
  const next = { ...prefs, removed: toggle(prefs.removed, profile.id, false), muted: toggle(prefs.muted, profile.id, false) };
  const existing = library(included, prefs).find(p => p.id === profile.id || p.url === profile.url ||
    (p.type === "profile" && profile.type === "profile" && p.network === "youtube" && profile.network === "youtube" &&
      p.handle.startsWith("@") && p.handle.toLowerCase() === profile.handle.toLowerCase()));
  if (existing && (existing.feed || !profile.feed)) throw new Error("Already saved. Use Enable to resume a muted source.");
  if (existing) {
    next.custom = next.custom.filter(p => p.id !== existing.id);
    next.muted = toggle(next.muted, existing.id, false);
  }
  // Re-adding a removed default as a bookmark must not silently subscribe.
  if (profile.feed && included.some(p => p.id === profile.id)) return next;
  if (next.custom.length >= 100) throw new Error("Limit of 100 custom profiles and posts reached.");
  return { ...next, custom: [...next.custom, profile] };
}
