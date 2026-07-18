import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { WebSocket as WsWebSocket } from "ws";

// @supabase/supabase-js constructs a realtime client that needs a global
// WebSocket, even though we only ever use REST + RPC. Node 22+ ships a native
// WebSocket; Node 20 does not. Provide one so the client works on any runtime.
// (No-op on Node 22+/browsers where WebSocket already exists.)
if (typeof (globalThis as { WebSocket?: unknown }).WebSocket === "undefined") {
  (globalThis as { WebSocket?: unknown }).WebSocket = WsWebSocket;
}

/**
 * Server-side Supabase client using the service role key.
 * Service role bypasses row-level security — only ever use it inside trusted
 * server code (Trigger.dev tasks), never in a browser.
 */
export function getSupabaseAdmin(): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  if (!url) throw new Error("SUPABASE_URL is not set");

  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");

  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export interface Business {
  id: string;
  name: string;
  type: string;
  whatsapp_phone_number_id: string | null;
  system_persona: string | null;
}

/** Look up the business that owns a given WhatsApp phone number id. */
export async function getBusinessByPhoneNumberId(
  phoneNumberId: string
): Promise<Business | null> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("businesses")
    .select("id, name, type, whatsapp_phone_number_id, system_persona")
    .eq("whatsapp_phone_number_id", phoneNumberId)
    .maybeSingle();

  if (error) throw new Error(`Failed to look up business: ${error.message}`);
  return data as Business | null;
}
