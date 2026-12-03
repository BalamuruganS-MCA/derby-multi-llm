import { redirect } from "next/navigation";

import { ChatShell } from "@/components/chat-shell";
import { getSessionContext } from "@/lib/auth";
import { publicLineup } from "@/lib/models";
import {
  allowAnonymous,
  isSupabaseConfigured,
  turnstileSiteKey,
} from "@/lib/config";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const { user, configured } = await getSessionContext();

  // Open by default. Only an explicit ALLOW_ANONYMOUS=false turns this into
  // an accounts-only deployment.
  if (configured && !user && !allowAnonymous) {
    redirect("/login");
  }

  return (
    <ChatShell
      userEmail={user?.email ?? null}
      configured={isSupabaseConfigured}
      turnstileSiteKey={turnstileSiteKey}
      lineup={publicLineup()}
    />
  );
}
