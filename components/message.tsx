"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

import { laneColor } from "@/lib/lane-colors";
import type { ChatMessage } from "@/lib/types";

const Markdown = dynamic(() => import("@/components/markdown"), {
  ssr: false,
  loading: () => <span className="placeholder">Rendering…</span>,
});

type Props = {
  message: ChatMessage;
  streaming?: boolean;
};

export function Message({ message, streaming = false }: Props) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  }

  const isAssistant = message.role === "assistant";
  const role = isAssistant ? "Assistant" : "You";
  const model = message.model?.trim();
  const lane = isAssistant ? laneColor(model) : "var(--signal)";

  return (
    <article
      className={`message message-${message.role}${
        streaming ? " message-streaming" : ""
      }`}
      style={{ "--lane": lane } as React.CSSProperties}
    >
      <div className="message-head">
        <span className="role">{role}</span>
        {isAssistant && model ? (
          <span className="model-chip">{model}</span>
        ) : null}
        {message.content ? (
          <div className="message-actions">
            <button type="button" className="text-button" onClick={copy}>
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        ) : null}
      </div>

      <div
        className={`message-body${streaming ? " caret" : ""}`}
        aria-live={streaming ? "polite" : undefined}
      >
        {isAssistant ? (
          message.content ? (
            <Markdown>{message.content}</Markdown>
          ) : (
            <span className="placeholder">Thinking…</span>
          )
        ) : (
          <span>{message.content}</span>
        )}
      </div>
    </article>
  );
}
