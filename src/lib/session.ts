import { supabase } from "@/integrations/supabase/client";

/** Guests play without registering: each browser gets an anonymous session. */
export async function ensureGuestSession(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  if (data.session) return data.session.user.id;
  const { data: created, error } = await supabase.auth.signInAnonymously();
  if (error || !created.user) throw error ?? new Error("Could not start a guest session");
  return created.user.id;
}
