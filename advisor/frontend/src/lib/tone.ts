export type Tone = "gain" | "loss" | "neutral"

/** Tone for a signed amount: positive gain, negative loss, zero/missing neutral. */
export function toneOf(n: number | null | undefined): Tone {
  if (n === null || n === undefined || n === 0 || Number.isNaN(n)) return "neutral"
  return n > 0 ? "gain" : "loss"
}

export type ScoreTier = "strong" | "moderate" | "weak"

/** 70+ strong, 50–69 moderate, below 50 weak (scores run 0–100). */
export function scoreTier(score: number): ScoreTier {
  if (score >= 70) return "strong"
  if (score >= 50) return "moderate"
  return "weak"
}
