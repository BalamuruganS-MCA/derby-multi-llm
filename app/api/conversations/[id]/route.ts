import { getSessionContext } from "@/lib/auth";
import {
  deleteConversation,
  getConversationMessages,
} from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const conversationId = Number(id);
  if (!Number.isInteger(conversationId) || conversationId <= 0) {
    return Response.json({ error: "Invalid conversation." }, { status: 400 });
  }

  const { supabase, user } = await getSessionContext();
  if (!supabase || !user) {
    return Response.json({ error: "Sign in to read this chat." }, { status: 401 });
  }

  const { data: conversation, error: conversationError } = await supabase
    .from("conversations")
    .select("id, title, mode, updated_at")
    .eq("id", conversationId)
    .maybeSingle();

  if (conversationError) {
    console.error("load conversation", conversationError);
    return Response.json({ error: "Could not load this chat." }, { status: 500 });
  }
  if (!conversation) {
    return Response.json({ error: "Conversation not found." }, { status: 404 });
  }

  try {
    const messages = await getConversationMessages(supabase, conversationId);
    return Response.json({
      conversation: {
        id: Number(conversation.id),
        title: conversation.title,
        mode: conversation.mode,
        updatedAt: conversation.updated_at,
      },
      messages,
    });
  } catch (error) {
    console.error("load messages", error);
    return Response.json({ error: "Could not load messages." }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const conversationId = Number(id);
  if (!Number.isInteger(conversationId) || conversationId <= 0) {
    return Response.json({ error: "Invalid conversation." }, { status: 400 });
  }

  const { supabase, user } = await getSessionContext();
  if (!supabase || !user) {
    return Response.json({ error: "Sign in first." }, { status: 401 });
  }

  try {
    await deleteConversation(supabase, conversationId);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("delete conversation", error);
    return Response.json({ error: "Could not delete this chat." }, { status: 500 });
  }
}
