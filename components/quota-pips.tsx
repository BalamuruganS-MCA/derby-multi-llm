"use client";

import type { QuotaState } from "@/lib/types";

type Props = {
  quota: QuotaState | null;
  local: boolean;
};

export function QuotaPips({ quota, local }: Props) {
  if (!quota || !quota.authed) {
    return (
      <div
        className="quota"
        role="status"
        aria-label="No server quota in this session"
      >
        <span className="quota-copy">
          {local ? "Local, no quota" : "Signed out"}
        </span>
      </div>
    );
  }

  const pipCount = Math.min(20, Math.max(4, quota.limit));
  const filled = Math.min(
    pipCount,
    Math.round((quota.used / Math.max(1, quota.limit)) * pipCount),
  );
  const low = quota.remaining <= Math.max(2, Math.ceil(quota.limit * 0.15));

  return (
    <div
      className="quota"
      role="status"
      aria-label={`${quota.remaining} of ${quota.limit} messages left today`}
      title={`${quota.used} used, ${quota.remaining} left today (UTC)`}
    >
      <div className="pips" aria-hidden="true">
        {Array.from({ length: pipCount }, (_, index) => {
          const isFilled = index < filled;
          return (
            <span
              className="pip"
              key={index}
              data-filled={isFilled}
              data-low={low && isFilled}
              style={{ "--i": index } as React.CSSProperties}
            />
          );
        })}
      </div>
      <span className="quota-copy">
        <b>{quota.remaining}</b> / {quota.limit} today
      </span>
    </div>
  );
}
