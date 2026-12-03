"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { Composer } from "@/components/composer";
import { DerbyBoard } from "@/components/derby-board";
import { Message } from "@/components/message";
import { QuotaPips } from "@/components/quota-pips";
import type { TurnstileHandle } from "@/components/turnstile";
import { readEventStream } from "@/lib/client-sse";
import { laneColor } from "@/lib/lane-colors";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type {
  ApiModel,
  ChatMessage,
  ConversationSummary,
  DerbyEntry,
  DerbyRace,
  QuotaState,
} from "@/lib/types";

const LOCAL_KEY = "derby.local.v1";
const LOCAL_LIMIT = 60;

const SUGGESTIONS = [
  "Explain a hard concept with one concrete analogy.",
  "Review a TypeScript function for race conditions.",
  "Draft a launch post that doesn't sound like AI.",
  "Plan a four-day build with zero budget.",
];

type Props = {
  userEmail: string | null;
  configured: boolean;
  turnstileSiteKey: string | null;
  lineup: ApiModel[];
};

type Mode = "solo" | "derby";

class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function uid() {
  return crypto.randomUUID();
}

function errorFrom(payload: unknown, fallback: string) {
  if (
    payload &&
    typeof payload === "object" &&
    "error" in payload &&
    typeof payload.error === "string"
  ) {
    return payload.error;
  }
  return fallback;
}

function relativeTime(iso: string) {
  const timestamp = new Date(iso).getTime();
  if (!Number.isFinite(timestamp)) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 45) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 604_800) return `${Math.floor(seconds / 86_400)}d ago`;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
  }).format(timestamp);
}

function isChatMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === "string" &&
    (row.role === "user" || row.role === "assistant") &&
    typeof row.content === "string"
  );
}

function IconList() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
      <path
        d="M3 4.5h10M3 8h10M3 11.5h6"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function IconClose() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true">
      <path
        d="M4 4l8 8M12 4l-8 8"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function IconArrow() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true">
      <path
        d="M8 13V3M3.5 7.5L8 3l4.5 4.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconPlus() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
      <path
        d="M8 3.5v9M3.5 8h9"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function IconFlag() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
      <path
        d="M4.2 14V2.6"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        d="M4.2 3h7.6l-1.7 2.5 1.7 2.5H4.2z"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ChatShell({
  userEmail,
  configured,
  turnstileSiteKey,
  lineup,
}: Props) {
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode>("solo");
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<"idle" | "streaming">("idle");
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const [quota, setQuota] = useState<QuotaState | null>(null);
  const [derby, setDerby] = useState<DerbyRace | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const turnstileRef = useRef<TurnstileHandle>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const derbyRef = useRef<HTMLDivElement>(null);
  const lastRaceAt = useRef(0);
  const shouldStick = useRef(true);

  const local = !userEmail;

  const refreshQuota = useCallback(async () => {
    try {
      const response = await fetch("/api/quota", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as QuotaState;
      setQuota(data);
    } catch {
      // A quota read should never block the app.
    }
  }, []);

  const refreshConversations = useCallback(async () => {
    if (!userEmail) return;
    try {
      const response = await fetch("/api/conversations", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as {
        conversations?: ConversationSummary[];
      };
      setConversations(data.conversations ?? []);
    } catch {
      // History is a convenience; chatting must keep working.
    }
  }, [userEmail]);

  useEffect(() => {
    let cancelled = false;

    if (!userEmail) {
      try {
        const raw = window.localStorage.getItem(LOCAL_KEY);
        if (raw) {
          const parsed: unknown = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const clean = parsed.filter(isChatMessage).slice(-LOCAL_LIMIT);
            // Local history only exists in the browser, so it cannot be read
            // during the server render. Hydrate it once after mount.
            // eslint-disable-next-line react-hooks/set-state-in-effect
            if (!cancelled) setMessages(clean);
          }
        }
      } catch {
        // Ignore corrupt local storage.
      }
    }

    void refreshQuota();
    if (userEmail) void refreshConversations();

    setHydrated(true);
    return () => {
      cancelled = true;
    };
  }, [refreshConversations, refreshQuota, userEmail]);

  useEffect(() => {
    if (!hydrated || userEmail) return;
    try {
      window.localStorage.setItem(
        LOCAL_KEY,
        JSON.stringify(messages.slice(-LOCAL_LIMIT)),
      );
    } catch {
      // Storage can be unavailable in private mode.
    }
  }, [hydrated, messages, userEmail]);

  useEffect(() => {
    if (!historyOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setHistoryOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [historyOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  useEffect(() => {
    if (!hydrated) return;
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
    const element = scrollRef.current;
    if (!element) return;

    if (messages.length === 0 && !derby) {
      element.scrollTop = 0;
      return;
    }

    // During a race, let the reader move across the board. Auto-scrolling to
    // the bottom would hide the first cards on a narrow screen.
    if (derby) return;
    if (!shouldStick.current) return;

    const frame = window.requestAnimationFrame(() => {
      element.scrollTop = element.scrollHeight;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [derby, hydrated, messages]);

  useEffect(() => {
    if (!derby || derby.startedAt === lastRaceAt.current) return;
    lastRaceAt.current = derby.startedAt;
    const frame = window.requestAnimationFrame(() => {
      derbyRef.current?.scrollIntoView({ block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [derby]);

  const handleToken = useCallback((token: string | null) => {
    setTurnstileToken(token);
  }, []);

  function resetHumanCheck() {
    setTurnstileToken(null);
    turnstileRef.current?.reset();
  }

  function applyQuota(next: { used: number; remaining: number } | null) {
    if (!next) return;
    setQuota((previous) => ({
      configured: previous?.configured ?? configured,
      authed: previous?.authed ?? Boolean(userEmail),
      limit: previous?.limit ?? 20,
      used: next.used,
      remaining: next.remaining,
    }));
  }

  function newChat() {
    abortRef.current?.abort();
    abortRef.current = null;
    setMessages([]);
    setActiveId(null);
    setDerby(null);
    setMode("solo");
    setError(null);
    setStatus("idle");
    setStreamingId(null);
    setHistoryOpen(false);
    setMenuOpen(false);
    setInput("");
    resetHumanCheck();
    shouldStick.current = true;
    if (!userEmail) {
      try {
        window.localStorage.removeItem(LOCAL_KEY);
      } catch {
        // Ignore.
      }
    }
  }

  async function openConversation(id: number) {
    if (status === "streaming") return;
    setLoadingConversation(true);
    setError(null);
    try {
      const response = await fetch(`/api/conversations/${id}`, {
        cache: "no-store",
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        conversation?: { mode?: string };
        messages?: ChatMessage[];
      };
      if (!response.ok) {
        throw new ApiError(
          errorFrom(data, "Could not load that chat."),
          response.status,
        );
      }
      setMessages(data.messages ?? []);
      setActiveId(id);
      setMode(data.conversation?.mode === "derby" ? "derby" : "solo");
      setDerby(null);
      setHistoryOpen(false);
      setMenuOpen(false);
      shouldStick.current = true;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        router.push("/login");
        return;
      }
      setError(
        cause instanceof Error ? cause.message : "Could not load that chat.",
      );
    } finally {
      setLoadingConversation(false);
    }
  }

  async function signOut() {
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase.auth.signOut();
    } finally {
      router.push("/login");
      router.refresh();
    }
  }

  async function runSolo(
    payload: Array<{ role: "user" | "assistant"; content: string }>,
    signal: AbortSignal,
    assistantId: string,
  ) {
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          messages: payload,
          conversationId: activeId,
          turnstileToken,
        }),
        signal,
      });

      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
          quota?: { used: number; remaining: number } | null;
        };
        applyQuota(data.quota ?? null);
        throw new ApiError(
          errorFrom(data, "The free models did not answer."),
          response.status,
        );
      }
      if (!response.body) throw new Error("The stream was empty.");

      for await (const event of readEventStream(response.body)) {
        if (event.event === "meta") {
          const data = event.data as {
            model?: ApiModel;
            conversationId?: number | null;
            quota?: { used: number; remaining: number } | null;
          };
          if (data.conversationId) setActiveId(data.conversationId);
          applyQuota(data.quota ?? null);
          if (data.model) {
            setMessages((previous) =>
              previous.map((message) =>
                message.id === assistantId
                  ? {
                      ...message,
                      model: `${data.model!.providerLabel} / ${data.model!.label}`,
                    }
                  : message,
              ),
            );
          }
        } else if (event.event === "delta") {
          const text = String(
            (event.data as { text?: unknown } | null)?.text ?? "",
          );
          if (!text) continue;
          setMessages((previous) =>
            previous.map((message) =>
              message.id === assistantId
                ? { ...message, content: message.content + text }
                : message,
            ),
          );
        } else if (event.event === "error") {
          throw new Error(
            String(
              (event.data as { message?: unknown } | null)?.message ??
                "The free model stopped early.",
            ),
          );
        } else if (event.event === "done") {
          const data = event.data as {
            conversationId?: number | null;
            quota?: { used: number; remaining: number } | null;
          };
          if (data.conversationId) setActiveId(data.conversationId);
          applyQuota(data.quota ?? null);
        }
      }
    } catch (cause) {
      if (signal.aborted) return;
      const message =
        cause instanceof Error
          ? cause.message
          : "The free models did not answer.";
      if (cause instanceof ApiError && cause.status === 401) {
        router.push("/login");
        return;
      }
      setError(message);
      setMessages((previous) =>
        previous.filter(
          (entry) => entry.id !== assistantId || entry.content.length > 0,
        ),
      );
    }
  }

  async function runDerby(
    payload: Array<{ role: "user" | "assistant"; content: string }>,
    signal: AbortSignal,
    prompt: string,
  ) {
    setDerby({
      prompt,
      entries: [],
      status: "starting",
      startedAt: Date.now(),
    });

    try {
      const response = await fetch("/api/derby", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          messages: payload,
          conversationId: activeId,
          turnstileToken,
        }),
        signal,
      });

      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
          quota?: { used: number; remaining: number } | null;
        };
        applyQuota(data.quota ?? null);
        throw new ApiError(
          errorFrom(data, "The derby could not start."),
          response.status,
        );
      }
      if (!response.body) throw new Error("The stream was empty.");

      for await (const event of readEventStream(response.body)) {
        if (event.event === "meta") {
          const data = event.data as {
            models?: ApiModel[];
            conversationId?: number | null;
            quota?: { used: number; remaining: number } | null;
          };
          if (data.conversationId) setActiveId(data.conversationId);
          applyQuota(data.quota ?? null);
          if (data.models) {
            setDerby((previous) =>
              previous
                ? {
                    ...previous,
                    status: "streaming",
                    entries: data.models!.map((model) => ({
                      model,
                      content: "",
                      status: "waiting" as const,
                    })),
                  }
                : previous,
            );
          }
        } else if (event.event === "model-start") {
          const data = event.data as { id?: string };
          setDerby((previous) =>
            previous
              ? {
                  ...previous,
                  entries: previous.entries.map((entry) =>
                    entry.model.id === data.id
                      ? { ...entry, status: "streaming" }
                      : entry,
                  ),
                }
              : previous,
          );
        } else if (event.event === "delta") {
          const data = event.data as { id?: string; text?: unknown };
          const text = String(data.text ?? "");
          if (!data.id || !text) continue;
          setDerby((previous) =>
            previous
              ? {
                  ...previous,
                  entries: previous.entries.map((entry) =>
                    entry.model.id === data.id
                      ? { ...entry, content: entry.content + text }
                      : entry,
                  ),
                }
              : previous,
          );
        } else if (event.event === "model-done") {
          const data = event.data as { id?: string; ms?: number };
          setDerby((previous) =>
            previous
              ? {
                  ...previous,
                  entries: previous.entries.map((entry) =>
                    entry.model.id === data.id
                      ? { ...entry, status: "done", ms: data.ms }
                      : entry,
                  ),
                }
              : previous,
          );
        } else if (event.event === "model-error") {
          const data = event.data as { id?: string; message?: string };
          setDerby((previous) =>
            previous
              ? {
                  ...previous,
                  entries: previous.entries.map((entry) =>
                    entry.model.id === data.id
                      ? {
                          ...entry,
                          status: "error",
                          error: data.message ?? "No answer.",
                        }
                      : entry,
                  ),
                }
              : previous,
          );
        } else if (event.event === "done") {
          const data = event.data as {
            conversationId?: number | null;
            quota?: { used: number; remaining: number } | null;
            ok?: boolean;
          };
          if (data.conversationId) setActiveId(data.conversationId);
          applyQuota(data.quota ?? null);
          setDerby((previous) =>
            previous ? { ...previous, status: "done" } : previous,
          );
        }
      }
    } catch (cause) {
      if (signal.aborted) {
        setDerby((previous) =>
          previous
            ? {
                ...previous,
                status: "done",
                entries: previous.entries.map((entry) =>
                  entry.status === "streaming"
                    ? { ...entry, status: "done" }
                    : entry,
                ),
              }
            : previous,
        );
        return;
      }
      if (cause instanceof ApiError && cause.status === 401) {
        router.push("/login");
        return;
      }
      setDerby(null);
      setError(
        cause instanceof Error ? cause.message : "The derby could not start.",
      );
    }
  }

  async function submit(raw?: string) {
    const content = (raw ?? input).trim();
    if (!content || status === "streaming" || derby) return;

    if (turnstileSiteKey && !turnstileToken) {
      setError("Complete the human check before sending.");
      return;
    }
    if (quota?.authed && quota.remaining <= 0) {
      setError(
        `You have used all ${quota.limit} messages for today. The free quota resets at midnight UTC.`,
      );
      return;
    }

    setError(null);
    setInput("");
    setMenuOpen(false);
    shouldStick.current = true;

    const userMessage: ChatMessage = {
      id: uid(),
      role: "user",
      content,
    };
    const history = [...messages, userMessage];
    setMessages(history);
    setStatus("streaming");

    const controller = new AbortController();
    abortRef.current = controller;

    const payload = history.map((message) => ({
      role: message.role,
      content: message.content,
    }));

    try {
      if (mode === "derby") {
        await runDerby(payload, controller.signal, content);
      } else {
        const assistantId = uid();
        setStreamingId(assistantId);
        setMessages([
          ...history,
          {
            id: assistantId,
            role: "assistant",
            content: "",
            model: null,
          },
        ]);
        await runSolo(payload, controller.signal, assistantId);
      }
    } finally {
      setStatus("idle");
      setStreamingId(null);
      abortRef.current = null;
      resetHumanCheck();
      void refreshQuota();
      void refreshConversations();
    }
  }

  function stop() {
    abortRef.current?.abort();
    setDerby((previous) =>
      previous
        ? {
            ...previous,
            status: "done",
            entries: previous.entries.map((entry) =>
              entry.status === "streaming"
                ? { ...entry, status: "done" }
                : entry,
            ),
          }
        : previous,
    );
  }

  function pickWinner(entry: DerbyEntry) {
    if (!entry.content.trim()) return;

    setMessages((previous) => [
      ...previous,
      {
        id: uid(),
        role: "assistant",
        content: entry.content,
        model: `${entry.model.providerLabel} / ${entry.model.label}`,
      },
    ]);
    setDerby(null);
    setMode("solo");
    setStatus("idle");
    setStreamingId(null);
    setError(null);
    shouldStick.current = true;

    if (activeId && userEmail) {
      void fetch(`/api/conversations/${activeId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          content: entry.content,
          model: `${entry.model.providerLabel} / ${entry.model.label}`,
        }),
      }).then((response) => {
        if (!response.ok) {
          setError("The answer is here, but it could not be saved.");
        } else {
          void refreshConversations();
        }
      });
    }
  }

  async function retryRace() {
    if (!derby || status === "streaming") return;
    if (turnstileSiteKey && !turnstileToken) {
      setError("Complete the human check, then try the race again.");
      return;
    }
    if (quota?.authed && quota.remaining <= 0) {
      setError(
        `You have used all ${quota.limit} messages for today. The free quota resets at midnight UTC.`,
      );
      return;
    }

    const prompt = derby.prompt;
    const payload = messages.map((message) => ({
      role: message.role,
      content: message.content,
    }));

    setError(null);
    setStatus("streaming");
    setDerby(null);
    shouldStick.current = true;

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await runDerby(payload, controller.signal, prompt);
    } finally {
      setStatus("idle");
      setStreamingId(null);
      abortRef.current = null;
      resetHumanCheck();
      void refreshQuota();
      void refreshConversations();
    }
  }

  function onScroll() {
    const element = scrollRef.current;
    if (!element) return;
    shouldStick.current =
      element.scrollHeight - element.scrollTop - element.clientHeight < 140;
  }

  function startDerby() {
    setMode("derby");
    setError(null);
  }

  const locked = Boolean(derby);
  const showHero = messages.length === 0 && !derby;

  const laneNames = lineup.map((model) => model.short);
  const laneList =
    laneNames.length === 0
      ? "Three free models"
      : laneNames.length === 1
        ? laneNames[0]
        : `${laneNames.slice(0, -1).join(", ")}${laneNames.length === 2 ? " and " : ", and "}${laneNames[laneNames.length - 1]}`;

  return (
    <div className="app">
      <aside className="rail" aria-label="Primary">
        <button
          type="button"
          className="rail-mark"
          aria-label="Derby home, start a new chat"
          onClick={newChat}
        >
          D
        </button>

        <div className="rail-tools">
          <button
            type="button"
            className="rail-tool"
            title="New chat"
            aria-label="New chat"
            onClick={newChat}
          >
            <IconPlus />
          </button>
          <button
            type="button"
            className="rail-tool"
            data-active={mode === "derby"}
            title="Derby mode"
            aria-label="Derby mode"
            onClick={startDerby}
          >
            <IconFlag />
          </button>
          {userEmail ? (
            <button
              type="button"
              className="rail-tool"
              title="Chat history"
              aria-label="Chat history"
              onClick={() => setHistoryOpen(true)}
            >
              <IconList />
            </button>
          ) : null}
        </div>

        <div className="rail-ticks">
          {conversations.map((conversation) => (
            <button
              key={conversation.id}
              type="button"
              className="rail-tick"
              data-active={activeId === conversation.id}
              title={conversation.title}
              aria-label={conversation.title}
              onClick={() => void openConversation(conversation.id)}
            />
          ))}
        </div>

        <div className="rail-foot">
          <span className="rail-label">
            {local ? "Local session" : "Race control"}
          </span>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="topbar-left">
            <span className="topbar-brand" aria-hidden="true">
              <span className="mark">D</span>
              <span className="wordmark">DERBY</span>
            </span>
            <span className="session" data-live={status === "streaming"}>
              <span className="session-dot" aria-hidden="true" />
              {status === "streaming" ? "Live" : "Paddock"}
            </span>
            <span className="topbar-note">
              {mode === "derby" ? "Three lanes, one prompt" : "Solo chat with fallback"}
            </span>
          </div>

          <div className="topbar-right">
            <QuotaPips quota={quota} local={local} />
            <button
              type="button"
              className="ghost-button desktop-only"
              onClick={newChat}
            >
              New chat
            </button>
            {userEmail ? (
              <button
                type="button"
                className="icon-button mobile-only"
                onClick={() => setHistoryOpen(true)}
                aria-label="Chat history"
              >
                <IconList />
              </button>
            ) : null}
            <button
              type="button"
              className="icon-button mobile-only"
              onClick={newChat}
              aria-label="New chat"
            >
              <IconPlus />
            </button>

            {userEmail ? (
              <div className="account">
                <button
                  type="button"
                  className="avatar"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-label="Account menu"
                  onClick={() => setMenuOpen((value) => !value)}
                >
                  {userEmail.slice(0, 1)}
                </button>
                {menuOpen ? (
                  <>
                    <div
                      className="menu-backdrop"
                      aria-hidden="true"
                      onClick={() => setMenuOpen(false)}
                    />
                    <div className="menu-panel" role="menu" aria-label="Account">
                      <p className="menu-email">{userEmail}</p>
                      <button
                        type="button"
                        role="menuitem"
                        className="menu-item"
                        onClick={() => {
                          setMenuOpen(false);
                          setHistoryOpen(true);
                        }}
                      >
                        History
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="menu-item"
                        onClick={newChat}
                      >
                        New chat
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="menu-item"
                        onClick={() => void signOut()}
                      >
                        Sign out
                      </button>
                    </div>
                  </>
                ) : null}
              </div>
            ) : configured ? (
              <Link href="/login" className="ghost-button">
                Sign in
              </Link>
            ) : null}
          </div>
        </header>

        <div className="scroll" ref={scrollRef} onScroll={onScroll}>
          <div className="shell">
            {showHero ? (
              <section className="hero">
                <div className="hero-copy">
                  <p className="kicker">Free models, no card, no trial</p>
                  <h1 className="hero-title">
                    <span>Ask once.</span>
                    <span>Keep the best</span>
                    <span>of three.</span>
                  </h1>
                  <p className="hero-lead">
                    {laneList} answer the same prompt in parallel. Read all
                    three, then continue with the one that helped.
                  </p>

                  <div className="prompt-list">
                    {SUGGESTIONS.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        className="prompt-row"
                        onClick={() => void submit(suggestion)}
                      >
                        <span className="prompt-mark" aria-hidden="true">
                          ↗
                        </span>
                        <span className="prompt-text">{suggestion}</span>
                      </button>
                    ))}
                  </div>

                  {!configured ? (
                    <div className="banner">
                      <span>
                        <b>Local mode.</b> History stays in this browser and no
                        server quota is enforced. Add a free provider key to{" "}
                        <code>.env.local</code> to make the models answer, and
                        Supabase for accounts.
                      </span>
                    </div>
                  ) : !userEmail ? (
                    <div className="banner">
                      <span>
                        <b>You are browsing signed out.</b> Sign in to save
                        history and get a daily free budget.{" "}
                        <Link href="/login">
                          Send a magic link
                        </Link>
                        .
                      </span>
                    </div>
                  ) : null}
                </div>

                <div className="hero-side">
                  <aside className="grid-panel" aria-label="Starting lineup">
                    <div className="grid-head">
                      <span className="grid-eyebrow">Starting grid</span>
                      <span className="grid-ready">
                        {lineup.length} lanes ready
                      </span>
                    </div>
                    <ol className="grid-list">
                      {lineup.map((model, index) => (
                        <li
                          key={model.id}
                          className="grid-row"
                          style={
                            {
                              "--lane": laneColor(model.id),
                            } as React.CSSProperties
                          }
                        >
                          <span className="grid-no">
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          <span className="grid-dot" aria-hidden="true" />
                          <div className="grid-model">
                            <b>{model.label}</b>
                            <span>{model.providerLabel}</span>
                          </div>
                          <span className="grid-tier">{model.tier}</span>
                        </li>
                      ))}
                    </ol>
                    <div className="grid-foot">
                      <span>One prompt in, {lineup.length} answers out</span>
                      <button
                        type="button"
                        className="grid-cta"
                        onClick={startDerby}
                      >
                        Race them
                        <IconArrow />
                      </button>
                    </div>
                  </aside>

                  <ol className="procedure" aria-label="How a race runs">
                    <li>
                      <span className="procedure-no">01</span>
                      <div>
                        <b>Ask once</b>
                        <p>One prompt leaves the grid for every model.</p>
                      </div>
                    </li>
                    <li>
                      <span className="procedure-no">02</span>
                      <div>
                        <b>Read sideways</b>
                        <p>Answers stream in parallel, first token to last.</p>
                      </div>
                    </li>
                    <li>
                      <span className="procedure-no">03</span>
                      <div>
                        <b>Keep one</b>
                        <p>Your pick becomes the chat. The rest are dropped.</p>
                      </div>
                    </li>
                  </ol>
                </div>
              </section>
            ) : null}

            {loadingConversation ? (
              <p className="placeholder" style={{ padding: "30px 0" }}>
                Loading conversation…
              </p>
            ) : null}

            {messages.length > 0 ? (
              <div className="thread">
                {messages.map((message) => (
                  <Message
                    key={message.id}
                    message={message}
                    streaming={message.id === streamingId}
                  />
                ))}
              </div>
            ) : null}

            {derby ? (
              <div ref={derbyRef}>
                <DerbyBoard
                  race={derby}
                  onPick={pickWinner}
                  onRetry={() => void retryRace()}
                  onNewChat={newChat}
                />
              </div>
            ) : null}
          </div>
        </div>

        <Composer
          value={input}
          onChange={setInput}
          onSubmit={() => void submit()}
          onStop={stop}
          mode={mode}
          onModeChange={setMode}
          streaming={status === "streaming"}
          locked={locked}
          error={error}
          turnstileSiteKey={turnstileSiteKey}
          turnstileReady={!turnstileSiteKey || Boolean(turnstileToken)}
          turnstileRef={turnstileRef}
          onTurnstileToken={handleToken}
        />
      </main>

      {historyOpen ? (
        <div
          className="drawer-backdrop"
          role="presentation"
          onClick={() => setHistoryOpen(false)}
        >
          <aside
            className="drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Chat history"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="drawer-head">
              <div>
                <span className="drawer-kicker">Saved races</span>
                <h2>Your history</h2>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => setHistoryOpen(false)}
                aria-label="Close history"
              >
                <IconClose />
              </button>
            </div>

            <div className="drawer-list">
              {conversations.length === 0 ? (
                <p className="drawer-empty">
                  No saved chats yet. Send a prompt to start one.
                </p>
              ) : (
                conversations.map((conversation) => (
                  <button
                    key={conversation.id}
                    type="button"
                    className="drawer-item"
                    data-active={activeId === conversation.id}
                    onClick={() => void openConversation(conversation.id)}
                  >
                    <span
                      className="drawer-glyph"
                      data-mode={conversation.mode}
                      aria-hidden="true"
                    >
                      {conversation.mode === "derby" ? "R" : "C"}
                    </span>
                    <span className="drawer-title">
                      <b>{conversation.title}</b>
                      <span>{relativeTime(conversation.updatedAt)}</span>
                    </span>
                  </button>
                ))
              )}
            </div>

            <div className="drawer-foot">
              <button type="button" className="ghost-button" onClick={newChat}>
                New chat
              </button>
              <span className="drawer-kicker" style={{ margin: 0 }}>
                {local ? "Local only" : "Synced"}
              </span>
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
