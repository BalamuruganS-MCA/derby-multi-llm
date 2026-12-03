import { streamText, type ModelMessage } from "ai";
import { z } from "zod";

import { allowAnonymous, isProduction } from "@/lib/config";
import {
  consumeQuota,
  ensureConversation,
  refundQuota,
  saveMessage,
} from "@/lib/db";
import { getSessionContext } from "@/lib/auth";
import { friendlyError, sse, sseResponse } from "@/lib/sse";
import { languageModel } from "@/lib/providers";
import { soloChain } from "@/lib/models";
import { SYSTEM_PROMPT } from "@/lib/prompt";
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
    return Response.json({ error: "Sign in to keep chatting." }, { status: 401 });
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

  const chain = soloChain();
  if (chain.length === 0) {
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
        mode: "solo",
      });
      await saveMessage(supabase, {
        conversationId,
        userId: user.id,
        role: "user",
        content: last.content,
      });
    } catch (error) {
      console.error("persist user message", error);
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

  const modelMessages: ModelMessage[] = parsed.messages
    .slice(-24)
    .map((message) => ({
      role: message.role,
      content: message.content,
    }));

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (event: string, data: unknown) => {
        if (closed) return;
        controller.enqueue(encoder.encode(sse(event, data)));
      };

      let fullText = "";
      let selected: (typeof chain)[number] | null = null;
      let lastError: unknown = null;

      for (const model of chain) {
        try {
          const result = streamText({
            model: languageModel(model),
            system: SYSTEM_PROMPT,
            messages: modelMessages,
            temperature: 0.7,
            maxOutputTokens: 1400,
            maxRetries: 0,
            abortSignal: request.signal,
          });

          const iterator = result.textStream[Symbol.asyncIterator]();
          const first = await iterator.next();
          if (first.done || !first.value) {
            throw new Error("Empty response");
          }

          selected = model;
          fullText = first.value;
          send("meta", {
            model: {
              id: model.id,
              label: model.label,
              short: model.short,
              providerLabel: model.providerLabel,
              tier: model.tier,
            },
            conversationId,
            quota,
          });
          send("delta", { text: first.value });

          for (;;) {
            const next = await iterator.next();
            if (next.done) break;
            if (!next.value) continue;
            fullText += next.value;
            send("delta", { text: next.value });
          }

          break;
        } catch (error) {
          lastError = error;
          if (selected) {
            // We already sent text; do not silently switch models mid-answer.
            console.error("stream failed after first token", error);
            send("error", {
              message:
                "The answer stopped early. The free model may have hit its rate limit.",
            });
            closed = true;
            controller.close();
            return;
          }
          console.error(`provider ${model.id} failed`, error);
        }
      }

      if (!selected) {
        console.error("all providers failed", lastError);
        if (supabase && user) {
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
        send("error", { message: friendlyError(lastError), quota });
        closed = true;
        controller.close();
        return;
      }

      let messageId: number | null = null;
      if (supabase && user && conversationId) {
        try {
          messageId = await saveMessage(supabase, {
            conversationId,
            userId: user.id,
            role: "assistant",
            content: fullText,
            model: `${selected.providerLabel} / ${selected.label}`,
          });
        } catch (error) {
          console.error("persist assistant message", error);
        }
      }

      send("done", {
        conversationId,
        messageId,
        model: selected.label,
        quota,
      });
      closed = true;
      controller.close();
    },
  });

  return sseResponse(stream);
}
