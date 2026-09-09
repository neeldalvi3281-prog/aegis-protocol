import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let browserClient: SupabaseClient | null = null;

/** Single publishable-key client. Never add service-role/secret keys here. */
export function getSupabase(): SupabaseClient {
  if (browserClient) return browserClient;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase publishable env vars missing");
  browserClient = createClient(url, key, {
    realtime: { params: { eventsPerSecond: 20 } },
  });
  return browserClient;
}
