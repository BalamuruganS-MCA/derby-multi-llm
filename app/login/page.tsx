import Link from "next/link";
import { redirect } from "next/navigation";

import { AuthForm } from "@/components/auth-form";
import { getSessionContext } from "@/lib/auth";
import { isSupabaseConfigured, turnstileSiteKey } from "@/lib/config";

export const dynamic = "force-dynamic";

import { publicLineup } from "@/lib/models";

const LANE_COLORS: Record<string, string> = {
  groq: "var(--lane-groq)",
  google: "var(--lane-google)",
  openrouter: "var(--lane-openrouter)",
};

const LANES = publicLineup().map((model) => ({
  name: model.label,
  provider: model.providerLabel,
  lane: LANE_COLORS[model.id] ?? "var(--lane)",
}));

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  if (!isSupabaseConfigured) redirect("/");

  const { user } = await getSessionContext();
  if (user) redirect("/");

  const { error } = await searchParams;

  return (
    <main className="login">
      <section className="login-brand">
        <Link href="/" className="brand-lockup">
          <span className="mark">D</span>
          <strong>DERBY</strong>
        </Link>

        <div className="login-pitch">
          <p className="kicker">Three lanes, one prompt</p>
          <h1 className="login-title">Pick the answer that earns it.</h1>
          <p className="login-copy">
            Derby asks several free models at once, streams every answer, and
            lets you continue with the one that actually helped. No card, no
            trial, a real daily budget.
          </p>

          <div className="login-lanes" aria-hidden="true">
            {LANES.map((lane) => (
              <div
                className="login-lane"
                key={lane.name}
                style={{ "--lane": lane.lane } as React.CSSProperties}
              >
                <b>{lane.name}</b>
                <span>{lane.provider}</span>
              </div>
            ))}
          </div>
        </div>

        <p className="login-foot">
          Groq, Google, and OpenRouter. Free tiers only.
        </p>
      </section>

      <section className="login-panel">
        <div className="login-card">
          {error === "auth" ? (
            <p
              className="login-status"
              data-error="true"
              style={{ marginTop: 0, marginBottom: 20 }}
            >
              That sign-in link expired or was already used. Send a new one.
            </p>
          ) : null}
          <AuthForm turnstileSiteKey={turnstileSiteKey} />
        </div>
      </section>
    </main>
  );
}
