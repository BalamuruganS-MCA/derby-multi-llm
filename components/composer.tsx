"use client";

import { useEffect, useRef } from "react";

import { Turnstile, type TurnstileHandle } from "@/components/turnstile";

type Mode = "solo" | "derby";

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  streaming: boolean;
  locked: boolean;
  error: string | null;
  turnstileSiteKey: string | null;
  turnstileReady: boolean;
  turnstileRef: React.RefObject<TurnstileHandle | null>;
  onTurnstileToken: (token: string | null) => void;
};

export function Composer({
  value,
  onChange,
  onSubmit,
  onStop,
  mode,
  onModeChange,
  streaming,
  locked,
  error,
  turnstileSiteKey,
  turnstileReady,
  turnstileRef,
  onTurnstileToken,
}: Props) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 160)}px`;
  }, [value]);

  useEffect(() => {
    if (!streaming && !locked) textareaRef.current?.focus();
  }, [mode, streaming, locked]);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (streaming || locked || !turnstileReady) return;
    onSubmit();
  }

  function keyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!streaming && !locked && turnstileReady) onSubmit();
    }
  }

  return (
    <div className="composer-dock">
      <form className="composer" onSubmit={submit}>
        <div className="composer-head">
          <div
            className="mode-switch"
            data-mode={mode}
            role="group"
            aria-label="Answer mode"
          >
            <span className="mode-thumb" aria-hidden="true" />
            <button
              type="button"
              aria-pressed={mode === "solo"}
              onClick={() => onModeChange("solo")}
              disabled={streaming || locked}
            >
              Solo
            </button>
            <button
              type="button"
              aria-pressed={mode === "derby"}
              onClick={() => onModeChange("derby")}
              disabled={streaming || locked}
            >
              Derby
            </button>
          </div>
          <span className="composer-note">
            {locked
              ? "Pick a winner to keep chatting"
              : mode === "solo"
                ? "One model, automatic fallback"
                : "Three models, one prompt"}
          </span>
        </div>

        <div className="composer-box">
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            placeholder={
              locked
                ? "Choose an answer above to continue…"
                : streaming
                  ? "Racing…"
                  : mode === "derby"
                    ? "Ask once. Let three free models answer…"
                    : "Ask anything…"
            }
            aria-label="Message"
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={keyDown}
            disabled={streaming || locked}
          />
          {streaming ? (
            <button
              type="button"
              className="send-button"
              data-stop="true"
              onClick={onStop}
              aria-label="Stop generating"
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <rect x="4.5" y="4.5" width="7" height="7" rx="1.5" fill="currentColor" />
              </svg>
            </button>
          ) : (
            <button
              type="submit"
              className="send-button"
              disabled={locked || !value.trim() || !turnstileReady}
              aria-label="Send message"
            >
              <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M8 13V3M3.5 7.5L8 3l4.5 4.5"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          )}
        </div>

        <div className="composer-foot">
          <span>
            <kbd>Enter</kbd> to send, <kbd>Shift</kbd> + <kbd>Enter</kbd> for a
            new line
          </span>
          <span>
            {!turnstileReady && !locked && !streaming
              ? "Human check running…"
              : mode === "derby"
                ? "One race counts as one message"
                : "Fallback is automatic"}
          </span>
        </div>

        {turnstileSiteKey ? (
          <div className="turnstile-slot">
            <Turnstile
              ref={turnstileRef}
              siteKey={turnstileSiteKey}
              action="chat"
              onToken={onTurnstileToken}
            />
          </div>
        ) : null}

        {error ? (
          <div className="composer-error" role="alert">
            {error}
          </div>
        ) : null}
      </form>
    </div>
  );
}
