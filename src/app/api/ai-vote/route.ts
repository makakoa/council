import { NextResponse } from "next/server";
import { decide } from "@/lib/decide";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import type { Question } from "@/lib/types";

/**
 * POST /api/ai-vote { questionId }
 *
 * Casts the AI council member's vote, but only if the question is still open,
 * at least half its timer has passed, and no person has voted yet. Any client
 * watching the question may call this; the checks and the one-AI-vote-per-
 * question index make repeat or early calls harmless.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { questionId?: unknown } | null;
  const questionId = Number(body?.questionId);
  if (!Number.isSafeInteger(questionId) || questionId <= 0) {
    return NextResponse.json({ error: "questionId required" }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  const { data: question } = await supabase
    .from("questions")
    .select("*")
    .eq("id", questionId)
    .maybeSingle<Question>();
  if (!question) return NextResponse.json({ error: "not found" }, { status: 404 });

  const now = Date.now();
  const created = Date.parse(question.created_at);
  const closes = Date.parse(question.closes_at);
  if (now >= closes) return NextResponse.json({ skipped: "closed" });
  if (now < created + (closes - created) / 2) return NextResponse.json({ skipped: "too early" });

  const { count } = await supabase
    .from("votes")
    .select("id", { count: "exact", head: true })
    .eq("question_id", questionId);
  if (count) return NextResponse.json({ skipped: "already has votes" });

  let decision;
  try {
    decision = await decide(question.prompt, question.choices);
  } catch (e) {
    console.error("ai-vote: decision failed", e);
    return NextResponse.json({ error: "decision failed" }, { status: 502 });
  }
  if (!decision) return NextResponse.json({ skipped: "model declined" });

  const { error } = await supabase.from("votes").insert({
    question_id: questionId,
    voter_id: null,
    is_ai: true,
    choice_index: decision.choiceIndex,
    ai_model: decision.model,
    ai_confidence: decision.confidence,
  });
  // 23505 = unique violation: another request already cast the AI vote.
  if (error && error.code !== "23505") {
    console.error("ai-vote: insert failed", error);
    return NextResponse.json({ error: "insert failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
