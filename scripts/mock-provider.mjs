/**
 * Tiny streaming mock for local UI work. It speaks both the OpenAI chat
 * completions format (Groq, OpenRouter) and the Gemini generateContent format
 * (Google), so all three derby lanes can run without real keys.
 *
 *   node scripts/mock-provider.mjs
 *   GROQ_API_KEY=test GROQ_BASE_URL=http://127.0.0.1:4010/v1 GROQ_MODEL=mock-1 \
 *   GOOGLE_GENERATIVE_AI_API_KEY=test GOOGLE_BASE_URL=http://127.0.0.1:4010/v1beta GOOGLE_MODEL=mock-2 \
 *   OPENROUTER_API_KEY=test OPENROUTER_BASE_URL=http://127.0.0.1:4010/v1 OPENROUTER_MODEL=mock-3 \
 *   npm run dev
 *
 * It is intentionally not imported by the app.
 */
import http from "node:http";

const PORT = Number(process.env.MOCK_PORT || 4010);

const LANES = [
  {
    id: "mock-1",
    ms: 22,
    text: "Short answer: cache at the edge when reads dominate, in the browser when the value is per-user, and in Redis when several services share it.\n\nEdge caching breaks on personalization. Browser caching breaks when you cannot invalidate it. Shared caches break when keys drift.\n\nStart with the browser. It is free and you will learn the invalidation problem first.",
  },
  {
    id: "mock-2",
    ms: 30,
    text: "There are three places a cache can live, and each one fails differently.\n\n**Browser cache.** Cheapest and fastest. Breaks the moment two users share a URL with different data.\n\n**Edge cache.** Great for public GETs. Breaks when the response depends on a cookie or a header you forgot to vary on.\n\n**Shared cache (Redis).** Works across services. Breaks when the key omits a dimension, so one tenant reads another tenant's row.\n\nThe rule: put the cache as close to the reader as correctness allows.",
  },
  {
    id: "mock-3",
    ms: 44,
    text: "Let me separate the three layers before comparing them.\n\n1. **HTTP caching** (`cache-control`, `etag`). Zero infrastructure. Breakage mode: stale responses after a deploy, because the validator did not change.\n\n2. **CDN or edge cache.** Absorbs traffic spikes. Breakage mode: private data leaking through a public cache key.\n\n3. **Application cache** (Redis, Memcached). Lets you cache fragments the HTTP layer cannot see. Breakage mode: thundering herds when a hot key expires.\n\nPick by blast radius, not by speed. The fastest cache is the one you can explain to the person debugging it at 3am.",
  },
];

function laneFor(value) {
  const id = String(value || "").toLowerCase();
  return LANES.find((lane) => lane.id === id) ?? LANES[0];
}

function writeOpenAi(res, parsed) {
  const lane = laneFor(parsed.model);
  const words = lane.text.split(/(\s+)/);
  let index = 0;

  res.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });

  const send = (payload) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  send({
    id: lane.id,
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model: lane.id,
    choices: [
      { index: 0, delta: { role: "assistant", content: "" }, finish_reason: null },
    ],
  });

  const timer = setInterval(() => {
    if (index >= words.length) {
      clearInterval(timer);
      send({
        id: lane.id,
        object: "chat.completion.chunk",
        created: Math.floor(Date.now() / 1000),
        model: lane.id,
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
        usage: { prompt_tokens: 12, completion_tokens: 80, total_tokens: 92 },
      });
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }

    send({
      id: lane.id,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: lane.id,
      choices: [
        { index: 0, delta: { content: words[index++] }, finish_reason: null },
      ],
    });
  }, lane.ms);
}

function writeGemini(res, lane, url) {
  const words = lane.text.split(/(\s+)/);
  let index = 0;
  const streaming = url.includes(":streamGenerateContent");

  if (!streaming) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        candidates: [
          {
            content: { role: "model", parts: [{ text: lane.text }] },
            finishReason: "STOP",
            index: 0,
          },
        ],
        usageMetadata: {
          promptTokenCount: 12,
          candidatesTokenCount: 80,
          totalTokenCount: 92,
        },
        modelVersion: lane.id,
      }),
    );
    return;
  }

  res.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });

  const send = (payload) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  const timer = setInterval(() => {
    if (index >= words.length) {
      clearInterval(timer);
      send({
        candidates: [
          {
            content: { role: "model", parts: [{ text: "" }] },
            finishReason: "STOP",
            index: 0,
          },
        ],
        usageMetadata: {
          promptTokenCount: 12,
          candidatesTokenCount: 80,
          totalTokenCount: 92,
        },
        modelVersion: lane.id,
      });
      res.end();
      return;
    }

    send({
      candidates: [
        {
          content: { role: "model", parts: [{ text: words[index++] }] },
          index: 0,
        },
      ],
      modelVersion: lane.id,
    });
  }, lane.ms);
}

const server = http.createServer((req, res) => {
  if (req.method !== "POST") {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { message: "Not found" } }));
    return;
  }

  const url = req.url || "";
  const isOpenAi = url.includes("/chat/completions");
  const isGemini = url.includes(":generateContent") || url.includes(":streamGenerateContent");

  if (!isOpenAi && !isGemini) {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { message: "Not found" } }));
    return;
  }

  let raw = "";
  req.on("data", (chunk) => {
    raw += chunk;
  });

  req.on("end", () => {
    let parsed = {};
    try {
      parsed = JSON.parse(raw);
    } catch {
      // Ignore malformed bodies; the mock is only for happy-path UI work.
    }

    if (isGemini) {
      const match = url.match(/models\/([^:?]+)/);
      writeGemini(res, laneFor(match?.[1]), url);
      return;
    }

    if (parsed.stream === false) {
      const lane = laneFor(parsed.model);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          id: lane.id,
          object: "chat.completion",
          created: Math.floor(Date.now() / 1000),
          model: lane.id,
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: lane.text },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 12, completion_tokens: 80, total_tokens: 92 },
        }),
      );
      return;
    }

    writeOpenAi(res, parsed);
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`mock provider on http://127.0.0.1:${PORT}/v1`);
});
