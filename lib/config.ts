export const isSupabaseConfigured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

// Chat is open by default: visitors can race models without an account.
// Set ALLOW_ANONYMOUS=false to require sign-in (and per-user quota).
export const allowAnonymous = process.env.ALLOW_ANONYMOUS !== "false";

export const isProduction = process.env.NODE_ENV === "production";

export const dailyMessageLimit = Math.min(
  200,
  Math.max(1, Number(process.env.DAILY_MESSAGE_LIMIT ?? 20) || 20),
);

export const turnstileSiteKey =
  process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || null;

export const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ||
  "http://localhost:3000";
