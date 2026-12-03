import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";

import { siteUrl } from "@/lib/config";
import type { ModelSpec } from "@/lib/models";

/**
 * Provider clients are stateless, so creating them per call is cheap and
 * avoids holding a stale key in module scope (important in serverless).
 */
export function languageModel(model: ModelSpec) {
  switch (model.id) {
    case "groq":
      return createGroq({
        apiKey: process.env.GROQ_API_KEY,
        baseURL: process.env.GROQ_BASE_URL || undefined,
      })(model.modelId);
    case "google":
      return createGoogleGenerativeAI({
        apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
        baseURL: process.env.GOOGLE_BASE_URL || undefined,
      })(model.modelId);
    case "openrouter":
      return createOpenRouter({
        apiKey: process.env.OPENROUTER_API_KEY,
        baseURL: process.env.OPENROUTER_BASE_URL || undefined,
        compatibility: "strict",
        appName: "Derby",
        appUrl: siteUrl,
      })(model.modelId);
  }
}
