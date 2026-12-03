import { getSessionContext } from "@/lib/auth";
import { listConversations } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { supabase, user } = await getSessionContext();

  if (!supabase || !user) {
    return Response.json({ conversations: [] });
  }

  try {
    const conversations = await listConversations(supabase);
    return Response.json({ conversations });
  } catch (error) {
    console.error("list conversations", error);
    return Response.json(
      { error: "Could not load your conversations." },
      { status: 500 },
    );
  }
}
