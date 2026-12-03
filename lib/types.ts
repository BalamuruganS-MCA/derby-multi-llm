export type ChatRole = "user" | "assistant";

export type ChatMessage = {
  id: string;
  role: ChatRole;
  content: string;
  model?: string | null;
  createdAt?: string;
};

export type ConversationSummary = {
  id: number;
  title: string;
  mode: "solo" | "derby";
  updatedAt: string;
};

export type QuotaState = {
  configured: boolean;
  authed: boolean;
  limit: number;
  used: number;
  remaining: number;
};

export type ApiModel = {
  id: string;
  label: string;
  short: string;
  providerLabel: string;
  tier: "fast" | "balanced" | "deep";
};

export type DerbyEntry = {
  model: ApiModel;
  content: string;
  status: "waiting" | "streaming" | "done" | "error";
  ms?: number;
  error?: string;
};

export type DerbyRace = {
  prompt: string;
  entries: DerbyEntry[];
  status: "starting" | "streaming" | "done";
  startedAt: number;
};
