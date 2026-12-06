import "server-only";

/**
 * Asks a decision model on OpenRouter to pick one of a question's choices.
 *
 * Decision models (TypeSafe's Jev, Google's Gemini Decision, ...) return a
 * typed answer with probabilities rather than free text, which is exactly
 * what a vote is. The model is swappable with the AI_DECISION_MODEL env var.
 *
 * Docs: https://openrouter.ai/docs/guides/features/decisions
 */

const ENDPOINT = "https://openrouter.ai/api/alpha/decisions";
export const DEFAULT_DECISION_MODEL = "~typesafe/jev-latest";

export type Decision = {
  choiceIndex: number;
  confidence: number;
  model: string;
};

type DecisionsResponse = {
  model?: string;
  answers?: Record<
    string,
    { type?: string; choice?: string; confidence?: number; probabilities?: Record<string, number> }
  >;
};

export async function decide(prompt: string, choices: string[]): Promise<Decision | null> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY is not set");
  const model = process.env.AI_DECISION_MODEL || DEFAULT_DECISION_MODEL;

  // Option keys must be stable identifiers; the choice text goes in the description.
  const criteria = Object.fromEntries(choices.map((c, i) => [`choice_${i}`, c]));

  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "X-Title": "The Council",
    },
    body: JSON.stringify({
      model,
      state: `Someone anonymously asked a council of strangers for advice:\n\n${prompt}`,
      questions: {
        vote: {
          type: "choice",
          instructions:
            "Pick the option a thoughtful, honest friend would recommend to the person who asked.",
          criteria,
        },
      },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new Error(`OpenRouter decisions request failed: ${res.status} ${await res.text()}`);
  }

  const data = (await res.json()) as DecisionsResponse;
  const answer = data.answers?.vote;
  // Fail closed: a refusal, missing answer or unexpected shape means no AI vote.
  if (answer?.type !== "choice" || !answer.choice) return null;
  const match = /^choice_(\d+)$/.exec(answer.choice);
  const choiceIndex = match ? Number(match[1]) : -1;
  if (!(choiceIndex >= 0 && choiceIndex < choices.length)) return null;

  const confidence = answer.confidence ?? answer.probabilities?.[answer.choice] ?? null;
  return {
    choiceIndex,
    confidence: typeof confidence === "number" ? Math.min(1, Math.max(0, confidence)) : 0,
    model: data.model ?? model,
  };
}
