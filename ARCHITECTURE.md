# Derby — Architecture

Derby is a zero-running-cost LLM chat with one differentiating flow: **a race**. One prompt goes out to three free models in parallel; every token streams into its own lane; the visitor keeps one answer and continues in a normal chat.

This document is the end-to-end map: runtime topology, request flows, wire protocol, data model, state machines, failure behavior, and the deployment contract.

---

## 1. Invariants

These rules hold everywhere in the codebase:

1. **No paid infrastructure.** Next.js on Netlify free, Supabase free, provider free tiers, Cloudflare Turnstile free.
2. **Provider keys never reach the browser.** Every model call happens in a Node route handler.
3. **One prompt → many answers, one winner.** A derby is ephemeral; only the picked answer is persisted.
4. **Quota is atomic.** Signed-in usage is an `INSERT … ON CONFLICT DO UPDATE … WHERE count < limit` in Postgres, never a read-then-write.
5. **Degrade, never crash.** No keys → local mode. No Supabase → browser history. Supabase unreachable → treated as signed out.
6. **Chat is open by default.** There is no sign-in wall; accounts exist for saved history and the per-user budget.

---

## 2. Runtime topology

```
┌──────────────────────────────── Browser ────────────────────────────────┐
│  React 19 client (ChatShell)                                            │
│  ├─ RSC page render ───────────────┐                                    │
│  ├─ POST /api/chat  (SSE) ─────────┤                                    │
│  ├─ POST /api/derby (SSE) ─────────┤                                    │
│  ├─ GET  /api/quota ───────────────┤                                    │
│  └─ /api/conversations[/id] ───────┤                                    │
└────────────────────────────────────┼────────────────────────────────────┘
                                     │ HTTPS
┌────────────────────────────────────▼────────────────────────────────────┐
│  Next.js 16 on Netlify (Node runtime)                                   │
│                                                                         │
│  proxy.ts ── refreshes the Supabase session cookie on every request     │
│  app/page.tsx ── server component, reads the session                    │
│  API routes ── validation → Turnstile → quota → provider → SSE          │
│                                                                         │
│  Turnstile siteverify ──► challenges.cloudflare.com                     │
│  AI SDK streamText ────► Groq / Google Gemini / OpenRouter              │
│  Supabase client ──────► Postgres + Auth (RLS enforced)                 │
└─────────────────────────────────────────────────────────────────────────┘
```

There is **one deployable**. No queue, no worker, no separate model gateway. Each request opens a provider stream and multiplexes it to the browser as Server-Sent Events.

---

## 3. Repository map

| Path | Responsibility |
|---|---|
| `app/page.tsx` | Server component; reads the session and renders `ChatShell`. Never redirects. |
| `app/layout.tsx` | Fonts, metadata, viewport, global shell. |
| `app/globals.css` | The whole design system: tokens, rail, topbar, hero, grid, race lanes, composer, drawer, login, responsive. |
| `app/login/page.tsx` | Optional sign-in page (linked from the topbar, never forced). |
| `app/auth/callback/route.ts` | Exchanges the Supabase PKCE code for a session cookie. |
| `app/api/chat/route.ts` | Solo turn: fallback chain, quota, persistence, SSE. |
| `app/api/derby/route.ts` | Parallel race: three lanes, per-lane events, refund on total failure. |
| `app/api/quota/route.ts` | Read-only daily budget for the header pips. |
| `app/api/conversations/...` | List, load, delete, and commit a derby winner. |
| `proxy.ts` | Next 16 proxy (formerly middleware); session refresh only. |
| `lib/models.ts` | Provider/model registry, dynamic labels, public lineup. |
| `lib/providers.ts` | Stateless AI SDK clients; base URLs overridable for mocks. |
| `lib/prompt.ts` | Shared system prompt. |
| `lib/sse.ts` | SSE frame writer, headers, friendly provider errors. |
| `lib/client-sse.ts` | Robust SSE parser (chunk boundaries, CRLF, final event). |
| `lib/auth.ts` | Session context: supabase client, user, configured. |
| `lib/db.ts` | Quota RPCs, conversation/message helpers, titles. |
| `lib/config.ts` | Env-derived flags and limits. |
| `lib/turnstile.ts` | Server-side siteverify + error copy. |
| `lib/types.ts` | Shared client/server types. |
| `components/chat-shell.tsx` | The client orchestrator: state machine, streaming, history, composer wiring. |
| `components/derby-board.tsx` | Race board: lanes, clock, progress, fastest chip, keep/retry. |
| `components/composer.tsx` | Mode switch, textarea, send/stop, Turnstile slot. |
| `components/message.tsx`, `markdown.tsx` | Message rendering with GFM. |
| `components/turnstile.tsx` | Explicit widget render, reset, token lifecycle. |
| `supabase/migrations/*.sql` | Tables, indexes, RLS, quota functions, triggers. |
| `scripts/mock-provider.mjs` | Dual-format OpenAI/Gemini mock for keyless demos. |

---

## 4. Page render and session

`app/page.tsx` is a server component with `dynamic = "force-dynamic"`:

```
getSessionContext()
  ├─ Supabase not configured → { supabase: null, user: null, configured: false }
  ├─ Configured → supabase.auth.getUser()
  │     ├─ user → render signed-in shell
  │     └─ error → log and render signed-out shell
  └─ always render ChatShell (no redirect)
```

`proxy.ts` matches every non-asset request and calls `updateSession()`, which uses `@supabase/ssr` to refresh expired tokens and write rotated cookies. It swallows auth-network errors so a Supabase outage cannot take the whole site down.

The client receives `userEmail`, `configured`, `turnstileSiteKey`, and the public lineup as props. Everything after that is client state plus fetch streams.

---

## 5. Solo flow (end to end)

```
User hits Enter
  │
  ├─ client: append user message, clear composer, mark streaming
  ├─ POST /api/chat { messages, conversationId, turnstileToken }
  │
  ├─ zod validates: 1–40 messages, each 1–16k chars
  ├─ last message must be role=user
  ├─ if Turnstile secret set → siteverify(token, remoteip, action=chat)
  ├─ chain = configured models in fallback order (Groq → Google → OpenRouter)
  ├─ if signed in → consume_quota(limit) atomically
  │     └─ over limit → 429 with used/remaining
  ├─ if signed in → ensure conversation + insert user message
  │     └─ persistence error → refund quota, 500
  │
  ├─ for each model in chain:
  │     streamText({ system, messages: last 24, temperature .7, max 1400 })
  │     wait for the FIRST token
  │       ├─ no token / error → try next provider
  │       └─ token → send meta, then stream deltas
  │             └─ error after first token → send error, stop (no silent switch)
  │
  ├─ if every provider failed → refund quota, send error
  ├─ if signed in → insert assistant message (provider / model label)
  └─ send done { conversationId, messageId, model, quota }
```

Why wait for the first token before sending `meta`: a provider can fail before producing anything. The fallback contract is "the user sees one model, and that model is the one that actually answered". Once text has been shown, switching models would misattribute output, so the stream ends with an error instead.

---

## 6. Derby flow (end to end)

```
User switches to Derby and sends
  │
  ├─ POST /api/derby { messages, conversationId, turnstileToken }
  ├─ same validation, Turnstile, quota, and user-message persistence as solo
  ├─ lineup = configured models, first three
  ├─ send meta { models, conversationId, quota }   ← board renders lanes immediately
  │
  ├─ Promise.allSettled(lineup.map(runLane))
  │     runLane(model):
  │       start clock
  │       streamText(...)
  │       first chunk → model-start { id, ttft }
  │       every chunk  → delta { id, text }
  │       finish       → model-done { id, ms, ttft, chars }
  │       failure      → model-error { id, message }
  │
  ├─ if successes === 0 and signed in → refund quota
  └─ send done { conversationId, quota, ok }
```

Each lane is isolated: one provider's failure never aborts the other two, and `Promise.allSettled` guarantees the HTTP stream closes only when every lane has settled.

**Nothing is persisted during the race** except the user's prompt. The client holds all three answers in memory. When the visitor presses **Keep this**:

1. `pickWinner()` appends the chosen answer to local messages.
2. The board unmounts, mode returns to `solo`.
3. If signed in and a conversation exists, `POST /api/conversations/:id/messages` inserts the assistant row and flips the conversation mode to `solo`.
4. The other two answers are dropped.

**Fastest lane** is computed client-side from the reported `ms` values, but only when at least two lanes finished with content; a single answer is never labelled fastest.

**Retry**: the client keeps the prompt in the race object. If every lane failed (`ok: false`, no answers), the board offers "Run it again" and "New chat". The retry path reuses the same prompt; the quota unit was already refunded server-side.

---

## 7. Wire protocol

All streaming responses are `text/event-stream` with `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no` (prevents proxy buffering). Frames are `event: <name>\ndata: <json>\n\n`.

### Solo

| Event | Payload | When |
|---|---|---|
| `meta` | `{ model, conversationId, quota }` | First token produced |
| `delta` | `{ text }` | Each token |
| `error` | `{ message, quota }` | All providers failed, or mid-stream failure |
| `done` | `{ conversationId, messageId, model, quota }` | Stream complete and persisted |

### Derby

| Event | Payload | When |
|---|---|---|
| `meta` | `{ models, conversationId, quota }` | Immediately |
| `model-start` | `{ id, ttft }` | First chunk of a lane |
| `delta` | `{ id, text }` | Each lane chunk |
| `model-done` | `{ id, ms, ttft, chars }` | Lane finished |
| `model-error` | `{ id, message }` | Lane failed |
| `done` | `{ conversationId, quota, ok }` | Every lane settled |

`lib/client-sse.ts` parses the stream manually (no `EventSource`, because the request is a POST with a JSON body). It handles chunk splits, CRLF, multi-line `data:`, and a final event without a trailing blank line.

---

## 8. Data model

```
auth.users
   │ 1:1
profiles ─────────────────────────────────────────────┐
                                                      │
conversations (id, user_id, title, mode, …)            │
   │ 1:N                                              │
messages (id, conversation_id, user_id, role, …) ◄────┘
                         │
usage_daily (user_id, day, messages)  ← one row per user per UTC day
```

| Table | Notes |
|---|---|
| `profiles` | Created by the `on_auth_user_created` trigger; display name from the email local part. |
| `conversations` | `bigint identity`; `(user_id, updated_at desc)` index; `updated_at` maintained by trigger. |
| `messages` | Denormalizes `user_id` so RLS is one indexed predicate; `(conversation_id, created_at, id)` supports ordered loads. |
| `usage_daily` | `(user_id, day)` primary key; no client write policy. |

### RLS

Every table has `ENABLE` **and** `FORCE ROW LEVEL SECURITY`. Policies use `to authenticated` and `(select auth.uid())` so Postgres caches the auth call once per statement instead of per row.

- `conversations`: one `FOR ALL` policy on `user_id`.
- `messages`: select/insert/delete restricted to the owner; insert additionally checks the parent conversation belongs to the same user.
- `usage_daily`: read-only for the owner.
- `profiles`: self read/update.

### Functions

| Function | Security | Purpose |
|---|---|---|
| `consume_quota(p_limit)` | `security definer`, pinned `search_path` | Atomic increment with a `WHERE messages < p_limit` guard; returns `allowed, used, remaining`. Execute granted to `authenticated` only. |
| `refund_quota()` | `security definer` | Decrements today's row, floored at zero; used when every provider fails. |
| `peek_quota(p_limit)` | `security invoker` | Read-only budget for the header; does not consume. |
| `handle_new_user()` | `security definer` | Creates the profile row on signup. |
| `touch_updated_at()` | default | Maintains `conversations.updated_at`. |

---

## 9. Authentication

- `@supabase/ssr` stores the session in cookies; the browser client and server client share the same format.
- Sign-in is **optional**: magic link via `signInWithOtp`, redirecting to `/auth/callback?next=/`.
- The callback validates `next` (must start with a single `/`), exchanges the PKCE code, and redirects.
- `getSessionContext()` treats an unreachable Supabase as signed out rather than failing the request.
- `signOut()` clears the browser session and refreshes the route.
- Production magic links need custom SMTP; Supabase's built-in sender is capped and returns `429 over_email_send_rate_limit` quickly.

---

## 10. Quota model

| Visitor | Behaviour |
|---|---|
| Signed in | One unit per solo turn or per derby. Atomic consume before any provider call. Refunded if all providers fail. `limit` defaults to 20, clamped 1–200. |
| Signed out | Open. No per-user counter. Turnstile still gates bots. |
| Supabase configured, `ALLOW_ANONYMOUS=false` | Signed-out chat is refused with 401 and the client sends the visitor to `/login`. |

The header renders pips for signed-in users and a "Local, no quota" label otherwise. The `/api/quota` response is also the source for that label.

---

## 11. Client state machine

`ChatShell` owns:

```
messages: ChatMessage[]        current thread (server or localStorage)
activeId: number | null        server conversation id
mode: "solo" | "derby"         composer toggle
status: "idle" | "streaming"   request in flight
derby: DerbyRace | null        ephemeral race board
quota: QuotaState | null       header pips
error: string | null           inline error card
```

Two persistence modes:

- **Signed in** → server history via `/api/conversations`; the thread is reloaded by id.
- **Signed out** → `localStorage["derby.local.v1"]`, capped at the last 60 valid messages. Hydration happens once after mount (SSR cannot read localStorage), then every message change rewrites the key.

Other behaviours:

- `shouldStick` keeps the view pinned to the bottom unless the user has scrolled up.
- `AbortController` powers Stop; a derby abort marks in-flight lanes done and keeps partial text.
- The composer is **locked** while a race is unpicked, forcing an explicit winner.
- The race board auto-scrolls into view once at the start.

---

## 12. Failure matrix

| Failure | Detection | Behaviour |
|---|---|---|
| One provider errors before first token (solo) | `streamText` throws / empty first chunk | Try the next provider silently |
| Provider dies mid-answer (solo) | Iterator throws after `selected` | Emit `error`, keep the partial text, no model switch |
| One lane fails (derby) | Per-lane catch | `model-error`, other lanes continue |
| All providers fail | `selected === null` / `successes === 0` | Refund quota, `error`/`done { ok: false }`, retry offered |
| Turnstile rejects | Siteverify `success: false` | 403 with a specific message (expired / missing / failed) |
| Quota exhausted | `consume_quota` returns `allowed: false` | 429 with used/remaining; UI explains the midnight UTC reset |
| Supabase write fails (prompt) | Error from `ensureConversation`/`saveMessage` | Refund quota, 500, no provider call |
| Supabase write fails (answer) | Error after successful stream | Answer stays in the UI; `done` still closes the stream |
| Supabase unreachable | `getUser()` throws | Treated as signed out; local mode still works |
| No provider keys | `availableModels()` empty | 503 with setup instructions; UI still renders |
| Client disconnects | `request.signal` | Provider streams abort; late `send()` calls are no-ops |

---

## 13. Configuration contract

| Variable | Required | Effect |
|---|---|---|
| `GROQ_API_KEY` | one of three | Enables the Groq lane and the first fallback slot |
| `GOOGLE_GENERATIVE_AI_API_KEY` | one of three | Enables the Gemini lane |
| `OPENROUTER_API_KEY` | one of three | Enables the OpenRouter lane |
| `GROQ_MODEL` / `GOOGLE_MODEL` / `OPENROUTER_MODEL` | no | Override model IDs; labels follow automatically |
| `GROQ_BASE_URL` / `GOOGLE_BASE_URL` / `OPENROUTER_BASE_URL` | no | Point the SDK at a mock or gateway |
| `DAILY_MESSAGE_LIMIT` | no | Signed-in budget, default 20, clamped 1–200 |
| `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY` | no | Enables auth, server history, quota |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` | no | Enables the bot gate; both must be set |
| `NEXT_PUBLIC_SITE_URL` | no | Canonical metadata, OpenRouter attribution |
| `ALLOW_ANONYMOUS` | no | Defaults **true**. `false` puts sign-in back in front of chat |

Model labels are derived from the configured IDs (`KNOWN_LABELS` map + prettifier), so changing `GROQ_MODEL` never leaves a stale name in the UI.

---

## 14. Zero-cost math

- Signed-in users are capped at `DAILY_MESSAGE_LIMIT` (20 by default).
- A derby counts as one unit, not three, even though it makes three provider calls.
- Provider free tiers are pooled: roughly 1.5k–2.5k requests/day across accounts, depending on model and account age.
- Anonymous traffic is unmetered per user. That is a deliberate product choice; if open traffic drains the pool, set `ALLOW_ANONYMOUS=false` or add an edge rate limit.
- Turnstile costs nothing and stops scripted abuse but is not a volume limiter.

---

## 15. Deployment (Netlify + Supabase)

1. Create a Supabase project and apply `supabase/migrations/20261203000000_init.sql`.
2. Add the project URL and anon key to Netlify environment variables.
3. Set `NEXT_PUBLIC_SITE_URL` to the production origin.
4. In Supabase **Authentication → URL Configuration**, set the Site URL and allow `https://your-domain/auth/callback`.
5. Configure custom SMTP (Resend/Brevo free tiers) for magic links, or enable Google OAuth, which sends no email.
6. Create a Turnstile widget and set both keys. Never deploy the always-pass test keys.
7. Deploy the repo. `netlify.toml` pins Node 22 and the Next build.

`maxDuration` is declared as 60s for the streaming routes. Netlify's plan limits still apply; keep answers short enough for the function window, or move to a host with longer-lived streaming functions.

---

## 16. Known limits / intentional non-goals

- **No anonymous per-IP budget.** Signed-out usage is open by design in the current build.
- **No partial-answer persistence.** If the connection drops mid-stream, only what the client received exists.
- **No cross-device guest history.** Local mode is per browser.
- **No server-side search or pagination** beyond the latest 40 conversations and 200 messages.
- **No background jobs.** Everything runs inside the request that started it.
- **No automated test suite yet.** Verification is manual: solo, derby, winner handoff, quota refusal, history load, mobile layout, production build.
- **In-memory race state is client-only.** A refresh during a race loses the race (by design: nothing to persist until a winner is picked).
