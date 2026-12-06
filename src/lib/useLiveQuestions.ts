"use client";

import { useEffect, useState } from "react";
import { ensureUserId, getSupabase } from "./supabase";
import type { Question, Vote } from "./types";

type Options = {
  /** Only this question. */
  questionId?: number;
  /** Only questions asked by the current user. */
  mine?: boolean;
  limit?: number;
};

type State = {
  userId: string | null;
  questions: Question[];
  votes: Vote[];
  loading: boolean;
  error: string | null;
};

function upsert<T extends { id: number }>(list: T[], item: T): T[] {
  const i = list.findIndex((x) => x.id === item.id);
  if (i === -1) return [...list, item];
  const next = list.slice();
  next[i] = item;
  return next;
}

/**
 * Loads questions with their votes and keeps both up to date via
 * Supabase Realtime (new questions, new votes, changed votes).
 */
export function useLiveQuestions({ questionId, mine = false, limit = 50 }: Options = {}): State {
  const [state, setState] = useState<State>({
    userId: null,
    questions: [],
    votes: [],
    loading: true,
    error: null,
  });

  useEffect(() => {
    const supabase = getSupabase();
    let cancelled = false;

    const channel = supabase.channel(`questions:${questionId ?? (mine ? "mine" : "all")}`);

    (async () => {
      try {
        const userId = await ensureUserId();

        let qq = supabase
          .from("questions")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(limit);
        if (questionId != null) qq = qq.eq("id", questionId);
        if (mine) qq = qq.eq("author_id", userId);
        const { data: questions, error: qErr } = await qq;
        if (qErr) throw qErr;

        const ids = (questions ?? []).map((q) => q.id);
        const { data: votes, error: vErr } = ids.length
          ? await supabase.from("votes").select("*").in("question_id", ids)
          : { data: [], error: null };
        if (vErr) throw vErr;

        if (cancelled) return;
        setState({
          userId,
          questions: (questions ?? []) as Question[],
          votes: (votes ?? []) as Vote[],
          loading: false,
          error: null,
        });

        channel
          .on(
            "postgres_changes",
            { event: "INSERT", schema: "public", table: "questions" },
            ({ new: q }) => {
              const question = q as Question;
              if (questionId != null && question.id !== questionId) return;
              if (mine && question.author_id !== userId) return;
              setState((s) => ({ ...s, questions: [question, ...s.questions.filter((x) => x.id !== question.id)] }));
            },
          )
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "votes",
              ...(questionId != null ? { filter: `question_id=eq.${questionId}` } : {}),
            },
            ({ new: v }) => {
              const vote = v as Vote;
              if (!vote?.id) return;
              setState((s) =>
                s.questions.some((q) => q.id === vote.question_id)
                  ? { ...s, votes: upsert(s.votes, vote) }
                  : s,
              );
            },
          )
          .subscribe();
      } catch (e) {
        if (!cancelled) {
          setState((s) => ({ ...s, loading: false, error: e instanceof Error ? e.message : String(e) }));
        }
      }
    })();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [questionId, mine, limit]);

  return state;
}
