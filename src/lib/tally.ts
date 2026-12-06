import type { Question, Vote } from "./types";

export type ChoiceTally = {
  onTime: number;
  late: number;
  ai: number;
};

export type Tally = {
  choices: ChoiceTally[];
  onTimeTotal: number;
  lateTotal: number;
  humanTotal: number;
  /** Index of the leading choice among on-time human votes, or null if none/tied. */
  leader: number | null;
  /** The AI council member's vote, if it cast one. */
  aiVote: Vote | null;
  /** The given user's vote, if any. */
  mine: Vote | null;
};

/**
 * Splits votes into on-time and late (cast after the question closed),
 * keeping the AI vote separate from human votes.
 */
export function tally(question: Question, votes: Vote[], userId?: string | null): Tally {
  const closesAt = Date.parse(question.closes_at);
  const choices: ChoiceTally[] = question.choices.map(() => ({ onTime: 0, late: 0, ai: 0 }));
  let onTimeTotal = 0;
  let lateTotal = 0;
  let aiVote: Vote | null = null;
  let mine: Vote | null = null;

  for (const v of votes) {
    if (v.question_id !== question.id) continue;
    const c = choices[v.choice_index];
    if (!c) continue;
    if (v.is_ai) {
      c.ai += 1;
      aiVote = v;
      continue;
    }
    if (userId && v.voter_id === userId) mine = v;
    if (Date.parse(v.cast_at) <= closesAt) {
      c.onTime += 1;
      onTimeTotal += 1;
    } else {
      c.late += 1;
      lateTotal += 1;
    }
  }

  let leader: number | null = null;
  let best = 0;
  choices.forEach((c, i) => {
    if (c.onTime > best) {
      best = c.onTime;
      leader = i;
    } else if (c.onTime === best && best > 0) {
      leader = null;
    }
  });

  return {
    choices,
    onTimeTotal,
    lateTotal,
    humanTotal: onTimeTotal + lateTotal,
    leader,
    aiVote,
    mine,
  };
}

export function percent(part: number, whole: number): number {
  return whole ? Math.round((part / whole) * 100) : 0;
}
