export type Question = {
  id: number;
  author_id: string;
  prompt: string;
  choices: string[];
  duration_seconds: number;
  created_at: string;
  closes_at: string;
};

export type Vote = {
  id: number;
  question_id: number;
  voter_id: string | null;
  choice_index: number;
  is_ai: boolean;
  ai_model: string | null;
  ai_confidence: number | null;
  cast_at: string;
};
