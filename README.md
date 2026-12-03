<div align="center">

# Derby

**Three lanes, one prompt — zero-cost multi-LLM streaming chat and benchmarking.**

[![Next.js 16](https://img.shields.io/badge/Next.js-16-black?logo=next.js)](https://nextjs.org/)
[![React 19](https://img.shields.io/badge/React-19-149eca?logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript)](https://www.typescriptlang.org/)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%26%20RLS-3ecf8e?logo=supabase)](https://supabase.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

[Architecture](./ARCHITECTURE.md) • [Quick Start](#quick-start) • [Database Setup](#database-setup-supabase) • [Deployment](#deployment) • [Security](#security-architecture)

</div>

---

## Overview

**Derby** is a zero-running-cost, full-stack LLM comparison and chat application built on a single deployable Node.js runtime. Instead of relying on paid inference endpoints or external message queues, Derby broadcasts a single user prompt across three free-tier AI providers (**Groq**, **Google Gemini**, and **OpenRouter**) in parallel over Server-Sent Events (SSE), allowing users to evaluate live token streams side-by-side and continue their thread with the strongest response.

Designed specifically for sustainable public betas without surprise cloud bills, Derby pairs visible client-side quota indicators with atomic PostgreSQL rate limiting and automatic quota refunds when upstream free tiers stall.

### Core Capabilities

* **Derby Mode (3-Lane Parallel Racing):** Streams responses from Groq, Google Gemini, and OpenRouter simultaneously over a multiplexed SSE connection. Users select the winning response to persist; losing drafts are discarded.
* **Solo Mode (Fault-Tolerant Fallback):** Streams a single conversation with a first-token gate and automatic provider failover (`Groq → Gemini → OpenRouter`), preventing silent hangs on rate-limited endpoints.
* **Atomic Quota & Auto-Refunds:** Counts each solo turn or 3-lane race as one daily unit enforced atomically in PostgreSQL (`consume_quota`), automatically refunding the unit (`refund_quota`) if all providers fail before emitting a token.
* **One-Click Dead-Race Retry:** Reruns failed prompts in place without duplicating conversation state.
* **Passwordless Auth & Persistent History:** Uses Supabase magic-link authentication, `FORCE ROW LEVEL SECURITY` (RLS), and keyset-indexed conversation storage.
* **Privacy-Friendly Bot Protection:** Integrates Cloudflare Turnstile verification across authentication and streaming chat routes.
* **Zero-Dependency Local Mode:** Boots cleanly without API keys or a database, falling back to browser-local storage or an included multi-provider streaming mock server.

---

## System Architecture

![Derby End-to-End Architecture](./architecture.png)

```text
Browser (React 19 ChatShell)
  ├── POST /api/chat           ──► Solo SSE stream (with first-token fallback gate)
  ├── POST /api/derby          ──► 3-Lane multiplexed parallel SSE stream
  ├── GET  /api/quota          ──► Read-only daily budget check (header pips)
  └── GET/POST /api/conversations ─► Authenticated history & winner persistence
                                        │
                                        ▼
                       Next.js 16 Node Runtime + Vercel AI SDK
                         ├── proxy.ts (cookie-bound session refresh)
                         ├── Cloudflare Turnstile server-side verification
                         └── Provider Routing: Groq ──► Gemini ──► OpenRouter
                                        │
                                        ▼
                           Supabase PostgreSQL + Auth
                         ├── FORCE ROW LEVEL SECURITY on all public tables
                         └── Atomic RPCs: consume_quota() / refund_quota()
```

For full details on SSE event schemas, database indexes, failure modes, and deployment contracts, see [`ARCHITECTURE.md`](./ARCHITECTURE.md).

---

## Tech Stack

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Framework** | Next.js 16 (App Router), React 19, TypeScript | Unified full-stack runtime with streaming Route Handlers |
| **AI Orchestration** | Vercel AI SDK (`streamText`) | Unified streaming abstraction across OpenAI-compatible and Gemini APIs |
| **LLM Providers** | Groq, Google AI Studio (Gemini), OpenRouter | Free-tier inference lanes with runtime model ID overrides |
| **Database & Auth** | Supabase (PostgreSQL, Magic Link Auth, RLS) | User identity, chat history persistence, and atomic rate limiting |
| **Bot Defense** | Cloudflare Turnstile | Server-verified, single-use CAPTCHA tokens |
| **Styling** | Tailwind CSS 4 + Custom CSS Tokens | Lightweight, responsive multi-lane UI without heavy component bloat |
| **Hosting** | Netlify / Vercel | Serverless Node runtime with long-lived SSE streaming support |

---

## Quick Start

### 1. Clone & Install

```bash
git clone https://github.com/BalamuruganS-MCA/derby-multi-llm.git
cd derby-multi-llm
npm install
cp .env.example .env.local
```

### 2. Configure Free Provider Keys

Derby boots in **local mode** with zero keys, but requires at least one provider key in `.env.local` for live AI responses (all three are recommended for full 3-lane Derby races):

```env
GROQ_API_KEY=gsk_...
GOOGLE_GENERATIVE_AI_API_KEY=AIza...
OPENROUTER_API_KEY=sk-or-v1-...
```

* **Groq:** [console.groq.com/keys](https://console.groq.com/keys)
* **Google AI Studio:** [aistudio.google.com/apikey](https://aistudio.google.com/apikey)
* **OpenRouter:** [openrouter.ai/keys](https://openrouter.ai/keys)

#### Model Overrides
Free-tier model catalogs evolve frequently. Override any lane in `.env.local` without modifying application code—UI lane badges update dynamically from the configured model IDs:

```env
GROQ_MODEL=openai/gpt-oss-120b
GOOGLE_MODEL=gemini-2.5-flash
OPENROUTER_MODEL=nvidia/nemotron-3-ultra-550b-a55b:free
```

### 3. Run the Development Server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

> **Access Control Note:** By default (`ALLOW_ANONYMOUS=true`), visitors can race models immediately while signed-in users unlock saved history and daily quota enforcement. Set `ALLOW_ANONYMOUS=false` in `.env.local` to require authentication before chatting.

---

## Testing Streaming Without API Keys

Derby includes a local streaming mock server (`scripts/mock-provider.mjs`) that emulates both OpenAI-compatible (Groq, OpenRouter) and Gemini SSE wire formats at varied speeds so you can test parallel racing, fallback routing, and error states offline.

**Terminal 1 — Start the mock provider server:**
```bash
npm run mock
```

**Terminal 2 — Point Next.js to the mock server (PowerShell):**
```powershell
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

*(Tip: Point any `*_BASE_URL` to an unused port such as `http://127.0.0.1:4999` to verify solo fallback and dead-lane recovery cards.)*

---

## Database Setup (Supabase)

1. Create a free project at [supabase.com](https://supabase.com).
2. Apply [`supabase/migrations/20261203000000_init.sql`](./supabase/migrations/20261203000000_init.sql) via the Supabase **SQL Editor** or CLI:
   ```bash
   supabase link --project-ref <your-project-ref>
   supabase db push
   ```
3. Add your project credentials to `.env.local`:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://<your-project-ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=<your-anon-or-publishable-key>
   ```
4. In **Authentication → URL Configuration**, set **Site URL** to your application origin and add `http://localhost:3000/auth/callback` (plus your production `/auth/callback` URL) under **Redirect URLs**.

### Schema & Security Highlights
* **Tables:** `profiles`, `conversations`, `messages`, and `usage_daily` using `bigint identity` primary keys and indexed foreign keys.
* **Row-Level Security:** Enabled and forced (`FORCE ROW LEVEL SECURITY`) across all public tables; `messages` denormalizes `user_id` so ownership policies execute as single-index lookups.
* **Atomic Quota RPCs:** `consume_quota(limit)` performs an atomic `INSERT ... ON CONFLICT DO UPDATE ... WHERE count < limit`, paired with `refund_quota()` and `peek_quota(limit)`.

### Production Email Delivery (Custom SMTP)
Supabase's built-in email service is strictly rate-limited (~2 emails/hour) and returns `429 over_email_send_rate_limit` under real traffic. Before public launch, configure a free custom SMTP provider (such as **Resend** or **Brevo**) under **Authentication → Settings → SMTP Settings**, or enable Google OAuth under **Authentication → Providers**.

---

## Bot Protection (Cloudflare Turnstile)

1. Create a Turnstile widget in the [Cloudflare Dashboard](https://dash.cloudflare.com/) and register your domains (`localhost`, `*.netlify.app`, or `*.vercel.app`).
2. Add your keys to `.env.local` (or use Cloudflare's official always-pass testing keys locally):
   ```env
   NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA
   TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
   ```

*(Optional)* To enforce CAPTCHA on Supabase magic-link requests as well, enable **Authentication → Settings → CAPTCHA → Turnstile** in Supabase and paste your secret key.

---

## Deployment

### Option A: Netlify (Recommended for Commercial / Public Apps)
1. Push this repository to GitHub and import it into [Netlify](https://app.netlify.com/).
2. Add all environment variables from `.env.example` under **Site configuration → Environment variables**.
3. Set `NEXT_PUBLIC_SITE_URL` to your production `https://...` URL and register `<NEXT_PUBLIC_SITE_URL>/auth/callback` in Supabase Auth.

### Option B: Vercel
1. Import the repository at [vercel.com/new](https://vercel.com/new) (Framework Preset: **Next.js**).
2. Add all variables from `.env.example` to **Production** and **Preview**, setting `NEXT_PUBLIC_SITE_URL` to your `.vercel.app` domain.
3. Add your `.vercel.app` domain to both **Supabase Redirect URLs** and **Cloudflare Turnstile Allowed Hostnames**.

> **Hosting Terms Note:** Vercel's free Hobby tier is restricted to personal, non-commercial use (§4) and permits telemetry/content usage per its terms (§3). Use **Netlify's free tier** or **Vercel Pro** for commercial public deployments.

---

## Free-Tier Capacity Planning

Across Groq, Google AI Studio, and OpenRouter free tiers, pooled capacity averages **~1,500–2,500 requests/day** depending on active model quotas. With a default `DAILY_MESSAGE_LIMIT=20` per user:

* Supports **~100 heavy daily active users** (exhausting all 20 turns) or **~250+ casual daily users**.
* Header quota pips, strict server-side Postgres enforcement, and cross-provider fallback keep the user experience transparent and predictable without requiring billing alerts.

---

## Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts the Next.js development server on `http://localhost:3000` |
| `npm run build` | Creates an optimized production build |
| `npm run start` | Runs the compiled production server |
| `npm run typecheck` | Runs strict TypeScript type checking (`tsc --noEmit`) |
| `npm run lint` | Runs ESLint across the codebase |
| `npm run mock` | Starts the local multi-provider SSE streaming mock server on port `4010` |

---

## Security Architecture

* **Strict Secret Isolation:** Provider API keys and Turnstile secrets are server-only and never exposed with `NEXT_PUBLIC_` prefixes; the client never receives a Supabase `service_role` key.
* **Hardened Database Functions:** `consume_quota` and `refund_quota` execute as `SECURITY DEFINER` with a pinned `search_path` and `EXECUTE` revoked from `public`.
* **Payload & Token Hygiene:** Prompts and streamed completions are bounded in size before forwarding to providers, and Turnstile tokens are single-use (300s TTL) with automatic widget resets after every submission.
* **Clean Dependency Audit:** Built on Next.js 16 with zero known high/critical `npm audit` advisories.

---

## License

Released under the [MIT License](./LICENSE).
