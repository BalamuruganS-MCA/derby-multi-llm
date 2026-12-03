import Link from "next/link";

export default function NotFound() {
  return (
    <main className="simple-page">
      <p className="kicker">404, off the board</p>
      <h1 className="simple-title">This page never raced.</h1>
      <p className="simple-copy">
        The link is wrong, or the chat moved on. Start a fresh prompt and let
        three free models answer.
      </p>
      <Link className="simple-link" href="/">
        Back to Derby
      </Link>
    </main>
  );
}
