import type { SupabaseClient } from "@supabase/supabase-js";

import {
  dailyMessageLimit,
  isSupabaseConfigured,
} from "@/lib/config";
import type { ChatMessage, ConversationSummary } from "@/lib/types";

export function titleFromPrompt(prompt: string) {
  const clean = prompt.replace(/\s+/g, " ").trim();
  if (!clean) return "New chat";
  return clean.length > 64 ? `${clean.slice(0, 61)}…` : clean;
}

export async function consumeQuota(supabase: SupabaseClient) {
  const { data, error } = await supabase.rpc("consume_quota", {
    p_limit: dailyMessageLimit,
  });
  if (error) throw error;

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error("Quota function returned no row");

  return {
    allowed: Boolean(row.allowed),
    used: Number(row.used ?? 0),
    remaining: Number(row.remaining ?? 0),
  };
}

export async function refundQuota(supabase: SupabaseClient) {
  const { error } = await supabase.rpc("refund_quota");
  if (error) throw error;
}

export async function peekQuota(supabase: SupabaseClient) {
  const { data, error } = await supabase.rpc("peek_quota", {
    p_limit: dailyMessageLimit,
  });
  if (error) throw error;

  const row = Array.isArray(data) ? data[0] : data;
  return {
    used: Number(row?.used ?? 0),
    remaining: Number(row?.remaining ?? dailyMessageLimit),
  };
}

export async function ensureConversation(
  supabase: SupabaseClient,
  userId: string,
  options: {
    conversationId?: number | null;
    prompt: string;
    mode: "solo" | "derby";
  },
) {
  if (options.conversationId) {
    const { data, error } = await supabase
      .from("conversations")
      .update({ mode: options.mode })
      .eq("id", options.conversationId)
      .eq("user_id", userId)
      .select("id")
      .maybeSingle();

    if (error) throw error;
    if (data) return Number(data.id);
  }

  const { data, error } = await supabase
    .from("conversations")
    .insert({
      user_id: userId,
      title: titleFromPrompt(options.prompt),
      mode: options.mode,
    })
    .select("id")
    .single();

  if (error) throw error;
  return Number(data.id);
}

export async function saveMessage(
  supabase: SupabaseClient,
  message: {
    conversationId: number;
    userId: string;
    role: "user" | "assistant" | "system";
    content: string;
    model?: string | null;
  },
) {
  const { data, error } = await supabase
    .from("messages")
    .insert({
      conversation_id: message.conversationId,
      user_id: message.userId,
      role: message.role,
      content: message.content,
      model: message.model ?? null,
    })
    .select("id")
    .single();

  if (error) throw error;
  return Number(data.id);
}

export async function listConversations(
  supabase: SupabaseClient,
): Promise<ConversationSummary[]> {
  const { data, error } = await supabase
    .from("conversations")
    .select("id, title, mode, updated_at")
    .order("updated_at", { ascending: false })
    .limit(40);

  if (error) throw error;

  return (data ?? []).map((row) => ({
    id: Number(row.id),
    title: String(row.title),
    mode: row.mode === "derby" ? "derby" : "solo",
    updatedAt: String(row.updated_at),
  }));
}

export async function getConversationMessages(
  supabase: SupabaseClient,
  conversationId: number,
): Promise<ChatMessage[]> {
  const { data, error } = await supabase
    .from("messages")
    .select("id, role, content, model, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(200);

  if (error) throw error;

  return (data ?? []).map((row) => ({
    id: String(row.id),
    role: row.role === "assistant" ? "assistant" : "user",
    content: String(row.content),
    model: row.model ?? null,
    createdAt: String(row.created_at),
  }));
}

export async function deleteConversation(
  supabase: SupabaseClient,
  conversationId: number,
) {
  const { error } = await supabase
    .from("conversations")
    .delete()
    .eq("id", conversationId);
  if (error) throw error;
}

export function quotaShape(authed: boolean) {
  return {
    configured: isSupabaseConfigured,
    authed,
    limit: dailyMessageLimit,
  };
}
