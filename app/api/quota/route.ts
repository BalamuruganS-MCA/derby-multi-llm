import { dailyMessageLimit, isSupabaseConfigured } from "@/lib/config";
import { getSessionContext } from "@/lib/auth";
import { peekQuota } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { supabase, user, configured } = await getSessionContext();

  if (!supabase || !user) {
    return Response.json({
      configured,
      authed: false,
      limit: dailyMessageLimit,
      used: 0,
      remaining: dailyMessageLimit,
    });
  }

  try {
    const quota = await peekQuota(supabase);
    return Response.json({
      configured: isSupabaseConfigured,
      authed: true,
      limit: dailyMessageLimit,
      used: quota.used,
      remaining: quota.remaining,
    });
  } catch (error) {
    console.error("peek quota", error);
    return Response.json(
      { error: "Could not read your quota." },
      { status: 500 },
    );
  }
}
