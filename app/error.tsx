"use client";

import { useEffect } from "react";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="simple-page">
      <p className="kicker">Something broke</p>
      <h1 className="simple-title">The race stalled.</h1>
      <p className="simple-copy">
        This one is on us, not the models. Try the page again. If it keeps
        happening, come back in a minute.
      </p>
      <button type="button" className="simple-link" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
