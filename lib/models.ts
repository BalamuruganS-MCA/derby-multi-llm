export type ProviderId = "groq" | "google" | "openrouter";

export type ModelSpec = {
  id: ProviderId;
  label: string;
  short: string;
  providerLabel: string;
  modelId: string;
  tier: "fast" | "balanced" | "deep";
  envKey: "GROQ_API_KEY" | "GOOGLE_GENERATIVE_AI_API_KEY" | "OPENROUTER_API_KEY";
};

/**
 * Friendly names for the free models we expect to serve. The label is derived
 * from the configured model id, so a different GROQ_MODEL/GOOGLE_MODEL never
 * ends up mislabelled in the race UI.
 */
const KNOWN_LABELS: Record<string, { label: string; short: string }> = {
  "llama-3.3-70b-versatile": { label: "Llama 3.3 70B", short: "Llama" },
  "openai/gpt-oss-120b": { label: "GPT-OSS 120B", short: "GPT-OSS" },
  "openai/gpt-oss-20b": { label: "GPT-OSS 20B", short: "GPT-OSS" },
  "qwen/qwen3.8-27b": { label: "Qwen 3.8 27B", short: "Qwen" },
  "gemini-2.5-flash": { label: "Gemini 2.5 Flash", short: "Gemini" },
  "gemini-3.5-flash": { label: "Gemini 3.5 Flash", short: "Gemini" },
  "gemini-3.5-flash-lite": { label: "Gemini 3.5 Flash Lite", short: "Gemini" },
  "nvidia/nemotron-3-ultra-550b-a55b:free": {
    label: "Nemotron 3 Ultra",
    short: "Nemotron",
  },
  "nvidia/nemotron-3.5-lightning:free": {
    label: "Nemotron 3.5 Lightning",
    short: "Nemotron",
  },
  "liquid/lfm-3-1.7b:free": { label: "LFM 3 1.7B", short: "LFM" },
  "google/gemma-4-31b-it:free": { label: "Gemma 4 31B", short: "Gemma" },
};

function prettifyModelId(modelId: string) {
  const base = modelId.split("/").pop()?.replace(/:free$/, "") ?? modelId;
  const words = base
    .split(/[-_]/)
    .filter(Boolean)
    .map((word) => {
      if (/^\d+(\.\d+)?b$/i.test(word)) return word.toUpperCase();
      if (/^gpt$/i.test(word)) return "GPT";
      if (/^[a-z]{1,3}$/i.test(word) && word === word.toUpperCase()) {
        return word;
      }
      if (/^\d/.test(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    });
  return words.join(" ");
}

function labelFor(modelId: string) {
  const known = KNOWN_LABELS[modelId];
  if (known) return known;
  const label = prettifyModelId(modelId);
  return { label, short: label.split(" ")[0] ?? label };
}

type ModelSeed = Omit<ModelSpec, "label" | "short">;

function withLabel(seed: ModelSeed): ModelSpec {
  return { ...seed, ...labelFor(seed.modelId) };
}

/**
 * All three providers have free tiers. The order is the solo fallback order:
 * fastest and most generous first.
 */
const MODELS: ModelSpec[] = [
  withLabel({
    id: "groq",
    providerLabel: "Groq",
    modelId: process.env.GROQ_MODEL || "openai/gpt-oss-120b",
    tier: "fast",
    envKey: "GROQ_API_KEY",
  }),
  withLabel({
    id: "google",
    providerLabel: "Google",
    modelId: process.env.GOOGLE_MODEL || "gemini-3.5-flash-lite",
    tier: "balanced",
    envKey: "GOOGLE_GENERATIVE_AI_API_KEY",
  }),
  withLabel({
    id: "openrouter",
    providerLabel: "OpenRouter",
    modelId:
      process.env.OPENROUTER_MODEL || "nvidia/nemotron-3-ultra-550b-a55b:free",
    tier: "deep",
    envKey: "OPENROUTER_API_KEY",
  }),
];

export function availableModels(): ModelSpec[] {
  return MODELS.filter((model) => Boolean(process.env[model.envKey]));
}

export function soloChain(): ModelSpec[] {
  return availableModels();
}

export function derbyLineup(): ModelSpec[] {
  return availableModels().slice(0, 3);
}

export function publicModelShape(model: ModelSpec) {
  return {
    id: model.id,
    label: model.label,
    short: model.short,
    providerLabel: model.providerLabel,
    tier: model.tier,
  };
}

/**
 * The full lineup independent of which keys are set. Used by the starting
 * grid so a visitor without keys still sees what the race will look like.
 */
export function publicLineup() {
  return MODELS.map(publicModelShape);
}
