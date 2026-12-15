import { buildPulseSystemPrompt } from "./context.js";
import { getChatModel } from "./models.js";
import { searchThisTurn, resolveSearchBackend } from "./search-agent.js";
import { localChat } from "../local-ai/index.js";
import type { ChatEnv, ChatMessage, ChatReply } from "./types.js";
export async function runChat(opts: {
  modelId: string;
  messages: ChatMessage[];
  env: ChatEnv;
  searchWeb?: boolean;
}): Promise<ChatReply> {
  const model = getChatModel(opts.modelId);
  if (!model) throw new Error("Unknown local model");
  const results = await searchThisTurn(opts.searchWeb, opts.messages, opts.env);
  const toolsUsed = ["query_pulse"];
  if (results) {
    toolsUsed.push("web_search");
    if (!results.length) throw new Error("Tavily returned no usable public sources.");
  }
  const extra = results ? "\nSearch data\n" + JSON.stringify(results.map(({title,snippet}) => [title,snippet]))
    .replaceAll("<","\\u003c").replaceAll(">","\\u003e") : "";
  const systemContent = buildPulseSystemPrompt(Boolean(results)) + extra;
  const messages = opts.messages.filter(m => m.role === "user" || m.role === "assistant");
  const lastQuestion = messages.at(-1);
  const history: ChatMessage[] = [];
  // Leave room for the system context and the local model's response budget.
  const questionBudget = lastQuestion ? Math.min(2400, Math.max(1200, 8200 - systemContent.length)) : 0;
  let budget = Math.max(0, 8200 - systemContent.length - questionBudget);
  for (const message of messages.slice(0, -1).slice(-8).reverse()) {
    const content = message.content.slice(0, Math.min(message.content.length, 1200));
    if (content.length + 80 > budget) break;
    history.unshift({ role: message.role, content });
    budget -= content.length + 80;
  }
  if (lastQuestion) history.push({ role: lastQuestion.role, content: lastQuestion.content.slice(0, questionBudget) });
  const reply = await localChat([{ role: "system", content: systemContent }, ...history], { maxTokens: 700 });
  return { reply: reply || "I could not generate a local answer.", modelId: model.id, toolsUsed, citations: results?.map(({title,url})=>({title,url})) ?? [], searchBackend: resolveSearchBackend(opts.env) };
}
