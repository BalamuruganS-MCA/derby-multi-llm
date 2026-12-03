export type StreamEvent = {
  event: string;
  data: unknown;
};

/**
 * Minimal SSE reader for the fetch streaming responses. Handles chunk
 * boundaries, CRLF, multi-line data, and the final unterminated event.
 */
export async function* readEventStream(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const parse = (raw: string): StreamEvent | null => {
    const lines = raw.replace(/\r\n/g, "\n").split("\n");
    let event = "message";
    const data: string[] = [];

    for (const line of lines) {
      if (!line || line.startsWith(":")) continue;
      if (line.startsWith("event:")) {
        event = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        data.push(line.slice(5).trimStart());
      }
    }

    if (data.length === 0) return null;

    const payload = data.join("\n");
    try {
      return { event, data: JSON.parse(payload) };
    } catch {
      return { event, data: payload };
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const raw = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const event = parse(raw);
        if (event) yield event;
        boundary = buffer.indexOf("\n\n");
      }
    }

    buffer += decoder.decode().replace(/\r\n/g, "\n");
    const final = parse(buffer);
    if (final) yield final;
  } finally {
    reader.releaseLock();
  }
}
