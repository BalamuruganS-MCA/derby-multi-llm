/**
 * Broadcast colors are assigned per provider and reused everywhere a model
 * appears: the starting grid, the race lanes, and saved answers. This file is
 * client-safe on purpose; it contains no keys or model ids.
 */
const LANES: Record<string, string> = {
  groq: "var(--lane-groq)",
  google: "var(--lane-google)",
  openrouter: "var(--lane-openrouter)",
};

export function laneColor(idOrLabel: string | null | undefined) {
  if (!idOrLabel) return "var(--signal)";
  const value = idOrLabel.toLowerCase();
  const key = Object.keys(LANES).find((lane) => value.includes(lane));
  if (key) return LANES[key];
  if (value.includes("llama")) return LANES.groq;
  if (value.includes("gemini")) return LANES.google;
  if (value.includes("nemotron")) return LANES.openrouter;
  return "var(--signal)";
}
