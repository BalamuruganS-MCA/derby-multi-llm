# Derby

**One prompt. Three free minds.**

Derby is a zero-cost LLM chat app. Ask once and watch three free models answer side by side, then continue with the answer that actually helped. It is built for a public beta with a real daily budget, not an unlimited free proxy.

- **Solo** — one conversation with automatic provider fallback (Groq → Gemini → OpenRouter).
- **Derby** — race the models in parallel and pick a winner. The other two answers are discarded.
- **Free-tier quota** — one message or one race counts as one unit; the counter is atomic in Postgres and refunded when every provider fails.
- **Retry a dead race** — if no model answers, one click reruns the same prompt.
- **Accounts + history** — Supabase magic links, row-level security, and server-side history.
- **Bot gate** — Cloudflare Turnstile on sign-in and chat.
- **Local mode** — during development, no keys and no Supabase? The UI still runs and stores history in the browser.

See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for the end-to-end system map: request flows, SSE protocol, data model, quota, failure modes, and deployment contract.

## Stack

| Layer | Choice | Why |
|---|---|---|
| App | Next.js 16 App Router, React 19, TypeScript | One deployable, streaming server routes |
| Models | Vercel AI SDK 7 + Groq, Google Gemini, OpenRouter free tiers | No GPU, no model hosting, automatic fallback |
| Data | Supabase Postgres + Auth, RLS | Free tier, auth, durable history, atomic quota |
| Styling | Tailwind 4 + hand-written CSS | Design tokens, not a component kit |
| Bot gate | Cloudflare Turnstile | Free, privacy-friendly CAPTCHA |
| Host | Netlify free tier (Vercel also works) | Next.js runtime; commercial use allowed. Vercel Hobby is non-commercial |

## Quick start

```bash
npm install
cp .env.example .env.local
npm run dev
```

Without keys the app boots in **local mode** and explains what is missing. To make the models answer, add at least one free key to `.env.local`:

```bash
GROQ_API_KEY=...
# and/or
GOOGLE_GENERATIVE_AI_API_KEY=...
# and/or
OPENROUTER_API_KEY=...
```

> **Open by default:** the chat is not behind a sign-in wall. Visitors can race models immediately; signing in saves history and enforces the per-user daily quota. Set `ALLOW_ANONYMOUS=false` to require an account. A production build with provider keys and no Supabase also stays open, so add Supabase to give signed-in users a quota.

Get them here:

- Groq: <https://console.groq.com/keys>
- Google AI Studio: <https://aistudio.google.com/apikey>
- OpenRouter: <https://openrouter.ai/keys>

Solo needs one key. The real Derby experience needs **all three**: with fewer keys, the board races fewer models. Missing providers are skipped, not faked.

All three free tiers change. If a model ID is retired, override it without touching code:

```bash
GROQ_MODEL=openai/gpt-oss-120b
GOOGLE_MODEL=gemini-3.5-flash-lite
OPENROUTER_MODEL=nvidia/nemotron-3-ultra-550b-a55b:free
```

The race labels are derived from the configured IDs, so the UI follows your override instead of showing a stale model name.

### Test streaming without keys

A tiny streaming mock is included so you can exercise the real AI SDK path and the Derby UI. It answers both the OpenAI format (Groq, OpenRouter) and the Gemini format (Google), so all three lanes can race without keys.

```bash
# terminal 1
npm run mock

# terminal 2 (PowerShell)
$env:GROQ_API_KEY='test'
$env:GROQ_BASE_URL='http://127.0.0.1:4010/v1'
$env:GROQ_MODEL='mock-1'
$env:GOOGLE_GENERATIVE_AI_API_KEY='test'
$env:GOOGLE_BASE_URL='http://127.0.0.1:4010/v1beta'
$env:GOOGLE_MODEL='mock-2'
$env:OPENROUTER_API_KEY='test'
$env:OPENROUTER_BASE_URL='http://127.0.0.1:4010/v1'
$env:OPENROUTER_MODEL='mock-3'
npm run dev
```

Each mock model answers with different text at a different speed, so the lanes look like a real race. Point one of the base URLs at a dead port to see fallback and the error card.

## Supabase setup

1. Create a free project at <https://supabase.com>.
2. Run [`supabase/migrations/20261203000000_init.sql`](./supabase/migrations/20261203000000_init.sql) in the SQL editor, or use the CLI:

   ```bash
   supabase link --project-ref <ref>
   supabase db push
   ```

3. Copy the project URL and anon key into `.env.local`:

   ```bash
   NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=...
   ```

4. In **Authentication → URL Configuration**, set the Site URL to your domain and add `http://localhost:3000/auth/callback` plus your production callback URL.
5. Sign-in uses email magic links. The included migration creates the quota function, indexes, RLS policies, and a `profiles` row trigger.

The app reads config at request time. Chat is open to signed-out visitors by default; signing in saves history and enforces the per-user daily quota. Set `ALLOW_ANONYMOUS=false` to put sign-in in front of the chat.

### Email delivery (required before launch)

Supabase's built-in email sender is for testing. It is capped at a couple of messages per hour and can reject new recipients, and the API answers `429 over_email_send_rate_limit` when the cap is hit. A public launch needs custom SMTP:

1. Create a free SMTP account. Resend (3,000/month) or Brevo (300/day) both work.
2. Verify the sender domain or address.
3. In Supabase **Authentication → Settings → SMTP Settings**, enable custom SMTP:

   | Field | Resend | Brevo |
   |---|---|---|
   | Host | `smtp.resend.com` | `smtp-relay.brevo.com` |
   | Port | `465` | `587` |
   | Username | `resend` | your Brevo login |
   | Password | your Resend API key | your Brevo SMTP key |

4. Send a test magic link from the login page. If it still fails, check **Authentication → Logs** for the exact error.

Without custom SMTP, sign-in works for the first few test messages and then stops. Google OAuth (`Authentication → Providers → Google`) is a viable alternative that sends no email at all.

### What the migration gives you

- `profiles`, `conversations`, `messages`, `usage_daily`
- `bigint identity` primary keys, indexed foreign keys
- RLS on every public table, with messages denormalizing `user_id` so the policy is an index lookup
- `consume_quota(limit)` — an atomic `insert … on conflict do update … where count < limit returning`
- `refund_quota()` — puts a unit back when every provider failed before the first token
- `peek_quota(limit)` — a read-only quota check for the UI
- keyset-friendly `(conversation_id, created_at, id)` message index and `(user_id, updated_at desc)` conversation index

## Turnstile setup

1. Create a Turnstile widget in the Cloudflare dashboard.
2. Add the keys:

   ```bash
   NEXT_PUBLIC_TURNSTILE_SITE_KEY=...
   TURNSTILE_SECRET_KEY=...
   ```

3. For local testing use Cloudflare's always-pass keys:

   ```bash
   NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA
   TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
   ```

If you also want Turnstile on Supabase magic links, enable **Authentication → Settings → CAPTCHA → Turnstile** and paste the secret. The login form already sends `captchaToken` when a site key is present.

Turnstile is not a rate limiter. It stops bots; the Postgres quota stops volume.

If you add a Content-Security-Policy, allow Cloudflare's script, frame, and connect hosts:

```text
script-src  'self' 'unsafe-inline' https://challenges.cloudflare.com
frame-src   https://challenges.cloudflare.com
connect-src 'self' https://challenges.cloudflare.com
```

The widget is rendered explicitly and resets after every request, so no nonce plumbing is required.

## Deploy (Netlify, free)

1. Push the repo to GitHub.
2. Import it into Netlify. The Next.js runtime is detected automatically.
3. Add every variable from `.env.example` in **Site configuration → Environment variables**.
4. Set `NEXT_PUBLIC_SITE_URL` to the production URL.
5. Add the production `/auth/callback` URL in Supabase Auth settings.

`netlify.toml` pins the build command and publishes the Next.js output.

The app ships open: visitors can chat without an account. Sign-in adds server-side history and the per-user quota. Set `ALLOW_ANONYMOUS=false` if you want to require accounts, or keep it open and rely on Turnstile plus the provider free tiers.

## Deploy (Vercel)

Vercel runs this app with no code changes: Next.js is detected, the route handlers stay on the Node runtime, and SSE streaming works. Two terms of service matter for a public launch:

- **Hobby is personal / non-commercial.** Vercel's terms (§4) say a Hobby plan may only be used "for your personal or non-commercial use." A commercial product needs Pro or Netlify free.
- **Hobby content may train models.** Under §3, Vercel may use Hobby content — including chat traffic — for model training. Factor that into your privacy copy.

Steps:

1. Push the repo to GitHub (or run `npx vercel` from this folder).
2. Import it at [vercel.com/new](https://vercel.com/new). Framework preset: **Next.js**. If the repo root is `D:\Project`, set the root directory to `llm-chat`.
3. Add every variable from `.env.example` to **Production** (and **Preview** if you test there). Never commit `.env.local`.
4. Set `NEXT_PUBLIC_SITE_URL` to the deployment origin, e.g. `https://your-app.vercel.app`.
5. Supabase → **Authentication → URL Configuration**: set the Site URL to the deployment origin, and add `https://your-app.vercel.app/auth/callback` (plus your custom domain) to Redirect URLs.
6. Cloudflare Turnstile → your widget → **Hostnames**: add the Vercel domain and any preview pattern you use, or the widget will reject the deployment.
7. Deploy.

The Hobby allowances that apply here (Fluid compute): **300s** max function duration (the routes declare 60), 4 CPU-hours, 360 GB-hours provisioned memory, 1M invocations, and 100 GB transfer per month. Waiting on provider tokens and Supabase is I/O, not active CPU, so 60-second streams are cheap; provisioned-memory time is the practical ceiling.

CLI alternative:

```bash
npx vercel          # link + preview
npx vercel --prod   # production
```

## The honest free-tier math

Free LLM tiers are shared and change without notice. At the time of writing, this lineup pools to roughly **1,500–2,500 requests/day** across providers, depending on model and account age. A daily limit of 20 messages/user means:

- ~100 daily users before the pool is tight.
- ~250 users if only a fraction chat every day.
- $0 works for a beta. It does not underwrite a public utility.

The design makes this visible instead of hiding it: pips in the header, a hard server-side quota, and fallback when a provider is rate-limited.

## Architecture

```
Browser
  └─ ChatShell (client) ── POST /api/chat ─────── solo SSE
                       └─ POST /api/derby ────── parallel SSE
                                                │
                                        AI SDK streamText
                                                │
                      Groq ──► Gemini ──► OpenRouter (fallback)
                                                │
                                   Supabase Postgres + RLS
```

- `/api/chat` streams one model, falling back to the next provider if the first never produces a token. If every provider fails, the quota unit is refunded.
- `/api/derby` starts all available models and multiplexes their deltas over one SSE stream. Nothing is persisted for losers; the winner is written by `/api/conversations/[id]/messages`. A race where no model answers is refunded and can be retried in place.
- `/api/quota` peeks the counter; the chat routes consume it atomically before calling a model.
- `/api/conversations` and `/api/conversations/[id]` provide signed-in history.

## Scripts

```bash
npm run dev        # development
npm run build      # production build
npm run start      # production server
npm run typecheck  # TypeScript
npm run lint       # ESLint (flat config)
npm run mock       # local mock for all three providers
```

## Security notes

- Provider keys and the Turnstile secret are server-only. Never prefix them with `NEXT_PUBLIC_`.
- **Anonymous traffic is not metered per user.** The daily budget applies to signed-in accounts. Anonymous visitors are still stopped by Turnstile, but if open traffic would drain your free tiers, set `ALLOW_ANONYMOUS=false` or add an edge rate limit.
- Supabase RLS is enabled and forced; the client never receives a service-role key.
- The quota and refund functions are `security definer` with a pinned `search_path` and execute revoked from `public`.
- Turnstile tokens are single-use and expire in 300 seconds; the widget resets after every request.
- Derby prompts and answers are capped in size before reaching a provider.
- `npm audit` is clean. The PostCSS advisory that affected Next 15 is fixed in Next 16.

## License

MIT. The included frontend-design and React/Supabase rule sets were used as implementation guidance, not vendored code.
#   d e r b y - m u l t i - l l m  
 