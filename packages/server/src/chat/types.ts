export interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export type SearchBackend = "tavily" | "none";

export interface ChatCitation {
  title: string;
  url: string;
}

export interface ChatReply {
  reply: string;
  modelId: string;
  toolsUsed: string[];
  citations: ChatCitation[];
  searchBackend: SearchBackend;
}

export type ChatProvider = "local";
export interface ChatEnv { tavilyKey?: string; }
