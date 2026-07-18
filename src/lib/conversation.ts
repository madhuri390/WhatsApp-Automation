// Conversation memory + flow state, stored in Supabase (table: conversations).
//
// Memory makes multi-turn chat work ("Do you do PT?" → "How much?").
// State drives the two structured flows: new-client onboarding and
// check-in / session-confirmation replies.
import { getSupabaseAdmin } from "./supabase.js";

/** Keep the last N messages as context for the model. */
const MEMORY_WINDOW = 12;

export interface ChatMessage {
  role: "customer" | "assistant";
  text: string;
  at: string; // ISO timestamp
}

export type ConversationState =
  | "idle"
  | "offer_onboarding"
  | "intake_name"
  | "intake_age"
  | "intake_goal"
  | "intake_injuries"
  | "intake_stats"
  | "intake_experience"
  | "intake_mode"
  | "intake_slot"
  | "awaiting_checkin"
  | "awaiting_confirm";

export interface Conversation {
  id: string;
  business_id: string;
  phone: string;
  messages: ChatMessage[];
  state: ConversationState;
  state_data: Record<string, string>;
}

/** Load (or lazily create) the conversation row for this customer. */
export async function getConversation(
  businessId: string,
  phone: string
): Promise<Conversation> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("conversations")
    .select("id, business_id, phone, messages, state, state_data")
    .eq("business_id", businessId)
    .eq("phone", phone)
    .maybeSingle();
  if (error) throw new Error(`Conversation lookup failed: ${error.message}`);
  if (data) return data as Conversation;

  const { data: created, error: insErr } = await supabase
    .from("conversations")
    .insert({ business_id: businessId, phone })
    .select("id, business_id, phone, messages, state, state_data")
    .single();
  if (insErr) throw new Error(`Conversation create failed: ${insErr.message}`);
  return created as Conversation;
}

/**
 * Persist the turn: append the customer message + assistant reply to history
 * (trimmed to the memory window) and save the new state.
 */
export async function saveTurn(
  convo: Conversation,
  opts: {
    customerText: string;
    assistantText: string;
    state: ConversationState;
    stateData?: Record<string, string>;
  }
): Promise<void> {
  const now = new Date().toISOString();
  const turn: ChatMessage[] = [
    { role: "customer", text: opts.customerText, at: now },
    { role: "assistant", text: opts.assistantText, at: now },
  ];
  const messages = [...convo.messages, ...turn].slice(-MEMORY_WINDOW);

  const supabase = getSupabaseAdmin();
  const { error } = await supabase
    .from("conversations")
    .update({
      messages,
      state: opts.state,
      state_data: opts.stateData ?? convo.state_data,
      updated_at: now,
    })
    .eq("id", convo.id);
  if (error) throw new Error(`Conversation save failed: ${error.message}`);
}

/**
 * Used by the evening digest when the BOT initiates (check-in, reminder):
 * record what we sent and arm the state so the reply is understood.
 */
export async function setOutboundState(
  businessId: string,
  phone: string,
  opts: {
    assistantText: string;
    state: ConversationState;
    stateData?: Record<string, string>;
  }
): Promise<void> {
  const convo = await getConversation(businessId, phone);
  const now = new Date().toISOString();
  const turn: ChatMessage[] = [
    { role: "assistant", text: opts.assistantText, at: now },
  ];
  const messages = [...convo.messages, ...turn].slice(-MEMORY_WINDOW);

  const supabase = getSupabaseAdmin();
  const { error } = await supabase
    .from("conversations")
    .update({
      messages,
      state: opts.state,
      state_data: opts.stateData ?? {},
      updated_at: now,
    })
    .eq("id", convo.id);
  if (error) throw new Error(`Conversation save failed: ${error.message}`);
}

/** Render recent history as plain text for the model prompt. */
export function historyAsText(convo: Conversation): string {
  if (convo.messages.length === 0) return "(no previous messages)";
  return convo.messages
    .map((m) => `${m.role === "customer" ? "Customer" : "You"}: ${m.text}`)
    .join("\n");
}
