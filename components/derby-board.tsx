"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import { laneColor } from "@/lib/lane-colors";
import type { DerbyEntry, DerbyRace } from "@/lib/types";

const Markdown = dynamic(() => import("@/components/markdown"), {
  ssr: false,
  loading: () => <span className="placeholder">Rendering…</span>,
});

type Props = {
  race: DerbyRace;
  onPick: (entry: DerbyEntry) => void;
  onRetry: () => void;
  onNewChat: () => void;
};

const STATUS_LABEL: Record<DerbyEntry["status"], string> = {
  waiting: "Queued",
  streaming: "Racing",
  done: "Done",
  error: "DNF",
};

function seconds(ms: number | undefined) {
  if (!ms) return "—";
  return `${(ms / 1000).toFixed(1)}s`;
}

function clock(ms: number) {
  const total = ms / 1000;
  if (total < 60) return `${total.toFixed(1)}s`;
  const minutes = Math.floor(total / 60);
  const rest = total - minutes * 60;
  return `${minutes}:${rest.toFixed(1).padStart(4, "0")}`;
}

export function DerbyBoard({ race, onPick, onRetry, onNewChat }: Props) {
  const [now, setNow] = useState(() => Date.now());
  const racing = race.status === "starting" || race.status === "streaming";

  useEffect(() => {
    if (!racing) return;
    const timer = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, [racing]);

  const finished = race.entries.filter(
    (entry) => entry.status === "done" || entry.status === "error",
  ).length;
  const answers = race.entries.filter(
    (entry) => entry.status === "done" && entry.content.trim().length > 0,
  ).length;
  const noAnswer = race.status === "done" && answers === 0;
  const rankable = race.entries.filter(
    (entry) => entry.status === "done" && entry.ms && entry.content.trim(),
  );
  const fastestId =
    rankable.length > 1
      ? rankable.reduce((best, entry) =>
          (entry.ms as number) < (best.ms as number) ? entry : best,
        ).model.id
      : null;

  const finishedMs = race.entries.reduce(
    (longest, entry) => Math.max(longest, entry.ms ?? 0),
    0,
  );
  const elapsed = racing ? Math.max(0, now - race.startedAt) : finishedMs;

  const segments = Math.max(1, race.entries.length || 3);

  return (
    <section className="race" aria-label="Derby race">
      <div className="race-head">
        <div className="race-title-wrap">
          <h2 className="race-title">The race</h2>
          <span className="live-badge" data-live={racing}>
            {racing ? "Live" : "Finished"}
          </span>
        </div>
        <div className="race-clock">
          <span>Elapsed</span>
          <b>{clock(elapsed)}</b>
        </div>
      </div>

      <p className="race-sub">
        {race.entries.length || 3} models on one prompt. Pick the answer you
        want to keep.
      </p>

      <div
        className="race-progress"
        style={{ "--segments": segments } as React.CSSProperties}
        aria-hidden="true"
      >
        {Array.from({ length: segments }, (_, index) => {
          const entry = race.entries[index];
          return (
            <span
              className="race-seg"
              key={entry?.model.id ?? `slot-${index}`}
              data-state={entry?.status ?? "waiting"}
              style={
                {
                  "--lane": entry ? laneColor(entry.model.id) : "var(--signal)",
                } as React.CSSProperties
              }
            />
          );
        })}
      </div>

      <div
        className="lanes"
        style={
          {
            "--cols": Math.max(1, race.entries.length || 3),
          } as React.CSSProperties
        }
      >
        {race.entries.length === 0
          ? Array.from({ length: 3 }, (_, index) => (
              <div className="lane" data-state="waiting" key={index}>
                <div className="lane-head">
                  <span className="lane-no">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="lane-dot" aria-hidden="true" />
                  <div className="lane-name">
                    <b>Model {index + 1}</b>
                    <span>Checking in</span>
                  </div>
                  <span className="lane-status">Queued</span>
                </div>
                <div className="lane-body">
                  <span className="placeholder">Waiting for the lineup…</span>
                </div>
                <div className="lane-foot">
                  <span className="lane-stat">—</span>
                  <button type="button" className="keep" disabled>
                    Keep this
                  </button>
                </div>
              </div>
            ))
          : race.entries.map((entry, index) => {
              const isFastest = entry.model.id === fastestId;
              const stat =
                entry.status === "streaming"
                  ? `${entry.content.length} chars`
                  : entry.status === "done"
                    ? `${seconds(entry.ms)} / ${entry.content.length} chars`
                    : entry.status === "error"
                      ? "No answer"
                      : "—";

              return (
                <article
                  className="lane"
                  data-state={entry.status}
                  key={entry.model.id}
                  style={
                    {
                      "--lane": laneColor(entry.model.id),
                    } as React.CSSProperties
                  }
                >
                  <div className="lane-head">
                    <span className="lane-no">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="lane-dot" aria-hidden="true" />
                    <div className="lane-name">
                      <b>{entry.model.label}</b>
                      <span>
                        {entry.model.providerLabel} ({entry.model.tier})
                      </span>
                    </div>
                    {isFastest ? <span className="lane-first">Fastest</span> : null}
                    <span className="lane-status">
                      {STATUS_LABEL[entry.status]}
                    </span>
                  </div>

                  <div className="lane-body">
                    {entry.content ? (
                      <div
                        className={
                          entry.status === "streaming" ? "caret" : undefined
                        }
                      >
                        <Markdown>{entry.content}</Markdown>
                      </div>
                    ) : entry.status === "error" ? (
                      <p className="lane-error">{entry.error}</p>
                    ) : (
                      <span className="placeholder">
                        {entry.status === "done"
                          ? "Empty answer."
                          : entry.status === "streaming"
                            ? "First token on its way…"
                            : "Queued for the start…"}
                      </span>
                    )}
                  </div>

                  <div className="lane-foot">
                    <span className="lane-stat">{stat}</span>
                    <button
                      type="button"
                      className="keep"
                      disabled={
                        entry.status !== "done" || !entry.content.trim()
                      }
                      onClick={() => onPick(entry)}
                      aria-label={`Keep the answer from ${entry.model.label}`}
                    >
                      {entry.status === "done"
                        ? "Keep this"
                        : entry.status === "error"
                          ? "No answer"
                          : "Racing"}
                    </button>
                  </div>
                </article>
              );
            })}
      </div>

      <div className="race-foot">
        <span>
          {noAnswer ? (
            <>
              No model produced an answer. Run the race again or start a new
              chat.
            </>
          ) : racing ? (
            <>
              Answers stream in parallel. Nothing is saved until you pick.
              {finished > 0 ? ` ${finished} of ${race.entries.length} in.` : ""}
            </>
          ) : (
            <>
              Your pick becomes the conversation. The other answers are
              discarded.
            </>
          )}
        </span>

        {noAnswer ? (
          <span className="race-actions">
            <button type="button" className="grid-cta" onClick={onRetry}>
              Run it again
            </button>
            <button type="button" className="text-button" onClick={onNewChat}>
              New chat
            </button>
          </span>
        ) : null}
      </div>
    </section>
  );
}
