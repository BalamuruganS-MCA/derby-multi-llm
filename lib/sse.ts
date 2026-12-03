export function sse(event: string, data: unknown) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function sseResponse(stream: ReadableStream<Uint8Array>) {
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

export function friendlyError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (/rate limit|429|quota|too many/i.test(message)) {
    return "That free model is rate-limited right now. Try again in a moment.";
  }
  if (/api key|unauthorized|401/i.test(message)) {
    return "A provider key was rejected. Check the key in .env.local.";
  }
  if (/not found|404/i.test(message)) {
    return "That model is no longer available. Set a current model ID in .env.local.";
  }
  return "The free model did not answer. Try again or pick another model.";
}
