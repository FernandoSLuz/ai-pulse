// Keep prefill small on CPU. Do not attach private saved models or unrelated
// headlines to a question that doesn't need them.
import { liveSuites } from "./facts.js";
import { LIVE_ROOT } from "./shared/livebench.js";

export function deviceQuestion(messages, models, stories, stack) {
  const question = messages.at(-1)?.content?.trim();
  if (!question || question.length > 1300) throw new Error("Use a question of 1–1300 characters.");
  const context = [], citations = [];
  if (/\b(news|headline|stories|not[ií]cias?|manchetes?|destaques?|resum[ao]|novidades?)\b/i.test(question)) {
    const count = /\b(news|headlines|stories|not[ií]cias|manchetes|destaques|novidades)\b/i.test(question) ? 3 : 1;
    for (const item of stories.slice(0,count)) {
      context.push([item.source, item.publishedAt.slice(0,10), item.title.slice(0,160),
        ...(count === 1 && item.summary ? [item.summary.slice(0,300)] : [])]);
      citations.push({title:item.source,url:item.link});
    }
  }
  const candidates = liveSuites(question);
  if (candidates.length <= 1 && !/\b(AA|artificial analysis|swe[- ]?bench)\b/i.test(question) &&
      (candidates.length || /\b(live[- ]?bench|modelos?|models?|ranking|benchmarks?|pre[çc]o|price|cost|custo|AA|intelligence|intelig[eê]ncia|lidera)\b/i.test(question))) {
    const capability = candidates[0];
    const price = /\b(pre[çc]o|price|cost|custo)\b/i.test(question);
    const score = m => capability ? m.evaluations?.[capability] : m.intelligence;
    const rows = models.filter(m => Number.isFinite(score(m))).sort((a,b) => score(b)-score(a)).slice(0,3);
    if (rows.length) {
      context.push([rows[0].indexVersion + " " + (capability ?? "overall") + " / 100", "descending",
        rows[0].fetchedAt?.slice(0,10), ...(price ? ["input/output USD per million tokens, null = unknown"] : [])]);
      context.push(...rows.map(m => [m.name, +score(m).toFixed(2), ...(price ? [m.priceInput,m.priceOutput] : [])]));
      citations.push({title:"LiveBench",url:LIVE_ROOT});
    }
  }
  if (/\b(stack|meus modelos|my models)\b/i.test(question)) context.push(["Stack",...stack.slice(0,4).map(e=>e.modelName)]);
  const history = messages.slice(-3,-1).map(m => [m.role,m.content.slice(0,140)]);
  const input = (context.length ? "Data: " + JSON.stringify(context) + "\n" : "") +
    (history.length ? "History: " + JSON.stringify(history) + "\n" : "") + question;
  return {input,citations};
}
