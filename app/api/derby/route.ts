import { streamText } from "ai";
import { z } from "zod";

import { allowAnonymous, isProduction } from "@/lib/config";
import { getSessionContext } from "@/lib/auth";
import {
  consumeQuota,
  ensureConversation,
  refundQuota,
  saveMessage,
} from "@/lib/db";
import { derbyLineup, publicModelShape } from "@/lib/models";
import { languageModel } from "@/lib/providers";
import { SYSTEM_PROMPT } from "@/lib/prompt";
import { friendlyError, sse, sseResponse } from "@/lib/sse";
import { clientIp, turnstileErrorMessage, verifyTurnstile } from "@/lib/turnstile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const bodySchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1).max(16_000),
      }),
    )
    .min(1)
    .max(40),
  conversationId: z.number().int().positive().nullable().optional(),
  turnstileToken: z.string().max(2048).nullable().optional(),
});

export async function POST(request: Request) {
  let parsed: z.infer<typeof bodySchema>;
  try {
    parsed = bodySchema.parse(await request.json());
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }

  const last = parsed.messages.at(-1);
  if (!last || last.role !== "user") {
    return Response.json({ error: "The last message must be from you." }, { status: 400 });
  }

  const { supabase, user, configured } = await getSessionContext();
  if (configured && !user && !allowAnonymous) {
    return Response.json({ error: "Sign in to run a derby." }, { status: 401 });
  }

  if (process.env.TURNSTILE_SECRET_KEY) {
    const check = await verifyTurnstile(parsed.turnstileToken, {
      remoteip: clientIp(request),
      expectedAction: "chat",
    });
    if (!check.success) {
      return Response.json(
        { error: turnstileErrorMessage(check) },
        { status: 403 },
      );
    }
  }

  const lineup = derbyLineup();
  if (lineup.length === 0) {
    return Response.json(
      {
        error:
          "No model keys are configured. Add GROQ_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY, or OPENROUTER_API_KEY to .env.local.",
      },
      { status: 503 },
    );
  }

  if (!configured && isProduction && !allowAnonymous) {
    return Response.json(
      {
        error:
          "This deployment has provider keys but no accounts. Add Supabase so every message counts against a quota, or set ALLOW_ANONYMOUS=true to accept open traffic.",
      },
      { status: 503 },
    );
  }

  let quota: { used: number; remaining: number } | null = null;
  if (supabase && user) {
    try {
      const consumed = await consumeQuota(supabase);
      if (!consumed.allowed) {
        return Response.json(
          {
            error: `You have used all ${consumed.used} messages for today. The free quota resets at midnight UTC.`,
            quota: consumed,
          },
          { status: 429 },
        );
      }
      quota = { used: consumed.used, remaining: consumed.remaining };
    } catch (error) {
      console.error("quota", error);
      return Response.json(
        { error: "Could not check your daily quota." },
        { status: 500 },
      );
    }
  }

  let conversationId: number | null = parsed.conversationId ?? null;
  if (supabase && user) {
    try {
      conversationId = await ensureConversation(supabase, user.id, {
        conversationId,
        prompt: last.content,
        mode: "derby",
      });
      await saveMessage(supabase, {
        conversationId,
        userId: user.id,
        role: "user",
        content: last.content,
      });
    } catch (error) {
      console.error("persist derby prompt", error);
      if (quota) {
        await refundQuota(supabase).catch((refundError) =>
          console.error("quota refund", refundError),
        );
      }
      return Response.json(
        { error: "Could not save this conversation." },
        { status: 500 },
      );
    }
  }

  const modelMessages = parsed.messages.slice(-24).map((message) => ({
    role: message.role,
    content: message.content,
  }));

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(sse(event, data)));
        } catch {
          closed = true;
        }
      };

      send("meta", {
        models: lineup.map(publicModelShape),
        conversationId,
        quota,
      });

      let successes = 0;

      await Promise.allSettled(
        lineup.map(async (model) => {
          const started = Date.now();
          let firstTokenAt: number | null = null;
          let text = "";

          try {
            const result = streamText({
              model: languageModel(model),
              system: SYSTEM_PROMPT,
              messages: modelMessages,
              temperature: 0.7,
              maxOutputTokens: 1200,
              maxRetries: 0,
              abortSignal: request.signal,
            });

            for await (const chunk of result.textStream) {
              if (!chunk) continue;
              if (firstTokenAt === null) {
                firstTokenAt = Date.now();
                send("model-start", {
                  id: model.id,
                  ttft: firstTokenAt - started,
                });
              }
              text += chunk;
              send("delta", { id: model.id, text: chunk });
            }

            if (!text) throw new Error("Empty response");
            successes += 1;
            send("model-done", {
              id: model.id,
              ms: Date.now() - started,
              ttft: firstTokenAt ? firstTokenAt - started : null,
              chars: text.length,
            });
          } catch (error) {
            console.error(`derby provider ${model.id} failed`, error);
            send("model-error", {
              id: model.id,
              message: friendlyError(error),
            });
          }
        }),
      );

      if (successes === 0 && supabase && user) {
        try {
          await refundQuota(supabase);
          quota = quota
            ? {
                used: Math.max(0, quota.used - 1),
                remaining: quota.remaining + 1,
              }
            : null;
        } catch (refundError) {
          console.error("quota refund", refundError);
        }
      }

      send("done", {
        conversationId,
        quota,
        ok: successes > 0,
      });
      closed = true;
      controller.close();
    },
  });

  return sseResponse(stream);
}
