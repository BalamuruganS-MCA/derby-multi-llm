import "server-only";

import type { SupabaseClient, User } from "@supabase/supabase-js";

import { isSupabaseConfigured } from "@/lib/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type SessionContext = {
  supabase: SupabaseClient | null;
  user: User | null;
  configured: boolean;
};

export async function getSessionContext(): Promise<SessionContext> {
  if (!isSupabaseConfigured) {
    return { supabase: null, user: null, configured: false };
  }

  const supabase = await createSupabaseServerClient();
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return { supabase, user, configured: true };
  } catch (error) {
    // A configured but unreachable Supabase should degrade to signed-out
    // rather than take the whole page down.
    console.error("supabase session", error);
    return { supabase, user: null, configured: true };
  }
}
