"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | undefined;

/** Browser Supabase client. Sessions persist in localStorage. */
export function getSupabase(): SupabaseClient {
  if (!client) {
    client = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    );
  }
  return client;
}

let signingIn: Promise<string> | undefined;

/**
 * Returns the current user's id, signing in anonymously the first time.
 * The anonymous identity is what makes "one vote per person" and
 * "my questions" work without accounts.
 */
export function ensureUserId(): Promise<string> {
  signingIn ??= (async () => {
    const supabase = getSupabase();
    const { data } = await supabase.auth.getSession();
    if (data.session) return data.session.user.id;
    const { data: anon, error } = await supabase.auth.signInAnonymously();
    if (error || !anon.user) {
      signingIn = undefined;
      throw error ?? new Error("Anonymous sign-in failed");
    }
    return anon.user.id;
  })();
  return signingIn;
}
