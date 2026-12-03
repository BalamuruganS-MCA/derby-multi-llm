import { z } from "zod";

import { getSessionContext } from "@/lib/auth";
import { saveMessage } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  content: z.string().min(1).max(32_000),
  model: z.string().max(120).optional().nullable(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const conversationId = Number(id);
  if (!Number.isInteger(conversationId) || conversationId <= 0) {
    return Response.json({ error: "Invalid conversation." }, { status: 400 });
  }

  let parsed: z.infer<typeof bodySchema>;
  try {
    parsed = bodySchema.parse(await request.json());
  } catch {
    return Response.json({ error: "Invalid message." }, { status: 400 });
  }

  const { supabase, user } = await getSessionContext();
  if (!supabase || !user) {
    return Response.json({ error: "Sign in first." }, { status: 401 });
  }

  const { data: conversation, error: conversationError } = await supabase
    .from("conversations")
    .select("id")
    .eq("id", conversationId)
    .maybeSingle();

  if (conversationError) {
    console.error("find conversation", conversationError);
    return Response.json({ error: "Could not save this answer." }, { status: 500 });
  }
  if (!conversation) {
    return Response.json({ error: "Conversation not found." }, { status: 404 });
  }

  try {
    const messageId = await saveMessage(supabase, {
      conversationId,
      userId: user.id,
      role: "assistant",
      content: parsed.content,
      model: parsed.model ?? null,
    });

    await supabase
      .from("conversations")
      .update({ mode: "solo" })
      .eq("id", conversationId);

    return Response.json({ messageId });
  } catch (error) {
    console.error("save derby winner", error);
    return Response.json({ error: "Could not save this answer." }, { status: 500 });
  }
}
