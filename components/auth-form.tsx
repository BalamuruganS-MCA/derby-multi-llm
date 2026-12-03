"use client";

import { useRef, useState } from "react";

import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { Turnstile, type TurnstileHandle } from "@/components/turnstile";

type Props = {
  turnstileSiteKey: string | null;
};

export function AuthForm({ turnstileSiteKey }: Props) {
  const [email, setEmail] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileHandle>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setStatus(null);

    if (!email.trim()) {
      setError("Enter your email first.");
      return;
    }
    if (turnstileSiteKey && !token) {
      setError("Complete the human check first.");
      return;
    }

    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: authError } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=/`,
          captchaToken: token ?? undefined,
        },
      });

      if (authError) throw authError;

      setStatus(
        "Check your inbox. The sign-in link works once and expires in an hour.",
      );
      setEmail("");
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : "Could not send the link.";
      setError(
        /rate limit|too many/i.test(message)
          ? "Too many sign-in emails right now. Wait a little while and try again."
          : message,
      );
      turnstileRef.current?.reset();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="login-form" onSubmit={onSubmit}>
      <p className="eyebrow">Sign in</p>
      <h2>Save your races.</h2>
      <p className="login-intro">
        A magic link is the only credential. We use it to save history and
        enforce the daily free budget.
      </p>

      <label className="field">
        <span>Email</span>
        <input
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          placeholder="you@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          disabled={busy}
        />
      </label>

      {turnstileSiteKey ? (
        <div className="turnstile-slot" style={{ justifyContent: "flex-start" }}>
          <Turnstile
            ref={turnstileRef}
            siteKey={turnstileSiteKey}
            action="login"
            onToken={setToken}
          />
        </div>
      ) : null}

      <button className="login-submit" type="submit" disabled={busy}>
        {busy ? "Sending link…" : "Send magic link"}
      </button>

      {status ? <p className="login-status">{status}</p> : null}
      {error ? (
        <p className="login-status" data-error="true">
          {error}
        </p>
      ) : null}

      <p className="login-foot">
        No password. No card. Supabase handles the email; Derby never sees it
        beyond your profile row.
      </p>
    </form>
  );
}
