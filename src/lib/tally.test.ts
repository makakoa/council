import { describe, expect, it } from "vitest";
import { tally } from "./tally";
import type { Question, Vote } from "./types";

const q: Question = {
  id: 1,
  author_id: "author",
  prompt: "Pizza or tacos?",
  choices: ["Pizza", "Tacos", "Both"],
  duration_seconds: 30,
  created_at: "2026-01-01T00:00:00Z",
  closes_at: "2026-01-01T00:00:30Z",
};

let nextId = 1;
const vote = (p: Partial<Vote>): Vote => ({
  id: nextId++,
  question_id: 1,
  voter_id: `u${nextId}`,
  choice_index: 0,
  is_ai: false,
  ai_model: null,
  ai_confidence: null,
  cast_at: "2026-01-01T00:00:10Z",
  ...p,
});

describe("tally", () => {
  it("splits on-time and late votes", () => {
    const t = tally(q, [
      vote({ choice_index: 0 }),
      vote({ choice_index: 1 }),
      vote({ choice_index: 1 }),
      vote({ choice_index: 0, cast_at: "2026-01-01T00:00:31Z" }),
    ]);
    expect(t.choices.map((c) => c.onTime)).toEqual([1, 2, 0]);
    expect(t.choices.map((c) => c.late)).toEqual([1, 0, 0]);
    expect(t.onTimeTotal).toBe(3);
    expect(t.lateTotal).toBe(1);
    expect(t.leader).toBe(1);
  });

  it("keeps the AI vote out of human totals", () => {
    const ai = vote({ voter_id: null, is_ai: true, choice_index: 2, ai_model: "typesafe/jev-1.14", ai_confidence: 0.7 });
    const t = tally(q, [ai]);
    expect(t.humanTotal).toBe(0);
    expect(t.aiVote).toBe(ai);
    expect(t.choices[2].ai).toBe(1);
    expect(t.leader).toBeNull();
  });

  it("finds my vote and reports ties as no leader", () => {
    const t = tally(
      q,
      [vote({ voter_id: "me", choice_index: 0 }), vote({ choice_index: 1 })],
      "me",
    );
    expect(t.mine?.choice_index).toBe(0);
    expect(t.leader).toBeNull();
  });

  it("ignores out-of-range choices and other questions", () => {
    const t = tally(q, [vote({ choice_index: 9 }), vote({ question_id: 2 })]);
    expect(t.humanTotal).toBe(0);
  });
});
