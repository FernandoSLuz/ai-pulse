import { CAPABILITIES, AA_URL, AA_METHOD, AA_API_DOCS, modelUrl } from "./shared/aa.js";
import { liveModel } from "./shared/measurements.js";
import { externalLink } from "./shared/urls.js";

const suites = [
  ["Long Agentic", /\b(long agentic|agentic|agentes?)\b/i],
  ["Reasoning", /\b(reasoning|racioc[ií]nio)\b/i],
  ["Coding", /\b(coding|code|programa[çc][aã]o|código)\b/i],
  ["Browser", /\b(browser|navega[çc][aã]o)\b/i],
  ["Data Analysis", /\b(data analysis|an[aá]lise de dados)\b/i],
  ["Research", /\b(research|pesquisa)\b/i],
  ["Design", /\bdesign\b/i],
];
const indices = [
  ["coding", suites[2][1]], ["agentic", suites[0][1]],
  ["engineering", /\b(engineering|engenharia)\b/i], ["legal", /\b(legal|direito)\b/i],
  ["healthcare_and_medical", /\b(healthcare|medical|sa[uú]de|medicina)\b/i],
  ["economics", /\b(economics|economia)\b/i],
  ["finance_and_accounting", /\b(finance|accounting|finan[çc]as|contabilidade)\b/i],
  ["strategy_and_ops", /\b(strategy|estrat[eé]gia|operations|opera[çc][oõ]es)\b/i],
];
const matches = (list, question) => list.filter(([,re])=>re.test(question)).map(([id])=>id);
export const liveSuites = question => matches(suites,question);
function collected(updated, stale, pt) {
  const date = Number.isFinite(Date.parse(updated)) ? new Date(updated).toLocaleString() : "—";
  return "\n" + (pt ? "Coleta" : "Fetched") + " · " + date +
    (stale ? (pt ? " · dados em cache" : " · cached") : "");
}
function leaders(items, score) {
  const rows = items.filter(r => Number.isFinite(score(r))).sort((a,b) => score(b) - score(a));
  return rows.filter(r => score(r) === score(rows[0]));
}
function unavailable(pt) {
  return { reply:pt ? "Não há medições salvas para essa avaliação." : "No saved results for that evaluation.", citations:[] };
}
async function liveAnswer(question, request, pt) {
  const matching = liveSuites(question);
  if (matching.length > 1 || (!matching.length && matches(indices,question).length)) return unavailable(pt);
  const suite = matching[0];
  const board = (await request("/api/benchmarks")).boards.find(b => b.id === "livebench");
  if (!board) return unavailable(pt);
  const score = row => suite ? row.values[suite] : row.score;
  const top = leaders(board.rows.filter(row => suite || !row.warning), score);
  if (!top.length) return unavailable(pt);
  return {
    reply: [board.name, board.sourceVersion, suite || (pt ? "Geral · cobertura completa" : "Overall · complete coverage")].join(" · ") +
      "\n" + top.map(r=>r.name).join(" · ") + " — " + score(top[0]).toFixed(2) + "/100" + collected(board.fetchedAt, board.stale, pt),
    citations: [{title:board.name,url:board.sourceUrl}, {title:board.sourceVersion,url:board.methodologyUrl}],
  };
}

export async function lookup(question, rankings, request) {
  const pt = /\b(quem|qual|lidera|primeiro|melhor|maior|not[ií]cias|novidades|destaques|hoje)\b/i.test(question);
  if (/\b(news|not[ií]cias|novidades|destaques)\b/i.test(question) &&
      /\b(latest|new|recent|today|hoje|recentes|novidades|destaques)\b/i.test(question) &&
      !/\b(search|pesquise|busque|web)\b/i.test(question)) {
    const period = /\b(today|hoje)\b/i.test(question) ? "today" : "week";
    const {items} = await request("/api/news?limit=3&period=" + period);
    const reply = items.length ? items.map(n => new Date(n.publishedAt).toLocaleString() + " · " + n.source + " · " + n.title).join("\n\n")
      : pt ? "Sem notícias salvas nesse período." : "No saved news in that period.";
    return {reply,citations:items.map(n => ({title:n.source,url:n.link}))};
  }
  if (!/\b(leads?|leader|top model|lidera|l[ií]der|primeiro colocado)\b/i.test(question) ||
      /\b(why|por que|search|web|price|speed|custo|preço|velocidade|yesterday|ontem)\b/i.test(question)) return null;
  if (/\b(frontiercode|hle|mmmu|terminal|swe[- ]?bench|automationbench|vision|visão|math|matemática)\b/i.test(question)) return unavailable(pt);
  const models=rankings?.testedModels ?? [];
  const aa=/\b(AA|artificial analysis|intelligence index)\b/i.test(question);
  const lb=/\blive[- ]?bench\b/i.test(question);
  if (aa && lb) return unavailable(pt);
  if (!aa && (lb || liveModel(models[0]))) return liveAnswer(question,request,pt);
  if (!models.length || liveModel(models[0])) return unavailable(pt);
  const keys=matches(indices,question);
  if (keys.length > 1 || (!keys.length && liveSuites(question).length)) return unavailable(pt);
  const test = CAPABILITIES.find(item=>item.key===keys[0]);
  if (!test && !aa && !/\b(intelligence|intelig[eê]ncia|geral|overall)\b/i.test(question)) return null;
  const score = m => test ? m.evaluations?.[test.key] : m.intelligence;
  const top = leaders(models, score);
  const winner = top[0];
  if (!winner) return unavailable(pt);
  const label = test ? "AA · " + test.label + " Index" : "Intelligence Index · " + winner.indexVersion;
  return {
    reply: label + "\n" + top.map(m => m.name).join(" · ") + " — " + score(winner).toFixed(2) + (pt ? " pontos" : " points") +
      collected(rankings.updatedAt ?? winner.fetchedAt, rankings.health?.stale, pt),
    citations:[{title:"Artificial Analysis",url:AA_URL},
      {title:label,url:test ? AA_API_DOCS : AA_METHOD},
      {title:winner.name,url:externalLink(winner.url) || modelUrl(winner.slug)}],
  };
}
