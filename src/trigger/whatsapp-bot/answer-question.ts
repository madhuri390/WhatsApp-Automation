import { schemaTask, logger } from "@trigger.dev/sdk";
import { z } from "zod";
import { getSupabaseAdmin, getBusinessByPhoneNumberId, type Business } from "../../lib/supabase.js";
import { embedText, generateAnswer, generateJson, transcribeAudio } from "../../lib/gemini.js";
import { sendWhatsAppMessage, downloadWhatsAppMedia } from "../../lib/whatsapp.js";
import {
  findClientByPhone,
  addClient,
  updateClient,
  appendCheckIn,
  appendAlert,
  emptyClient,
  type ClientWithRow,
  type AlertType,
} from "../../lib/sheets.js";
import {
  getConversation,
  saveTurn,
  historyAsText,
  type Conversation,
  type ConversationState,
} from "../../lib/conversation.js";

// Below this retrieval similarity we treat the knowledge base as "no good
// match" and give an honest fallback instead of letting the model guess.
const MIN_SIMILARITY = 0.45;
const TOP_K = 5;

interface MatchedChunk {
  id: string;
  content: string;
  source: string | null;
  similarity: number;
}

/** Today's date as YYYY-MM-DD in the trainer's timezone. */
function todayIST(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

// ---------------------------------------------------------------------------
// Trainer alerts — WhatsApp ping + a permanent row in the Alerts tab
// ---------------------------------------------------------------------------

async function alertTrainer(opts: {
  phoneNumberId: string;
  type: AlertType;
  client: string;
  details: string;
}): Promise<void> {
  await appendAlert({
    timestamp: new Date().toISOString(),
    type: opts.type,
    client: opts.client,
    details: opts.details,
  });

  const trainerNumber = process.env.TRAINER_WHATSAPP;
  if (!trainerNumber) {
    logger.warn("TRAINER_WHATSAPP not set — alert logged to sheet only");
    return;
  }
  try {
    await sendWhatsAppMessage({
      phoneNumberId: opts.phoneNumberId,
      to: trainerNumber,
      text: `🔔 ${opts.type} — ${opts.client}\n${opts.details}`,
    });
  } catch (err) {
    // An alert failure must never break the customer's reply.
    logger.error("Trainer WhatsApp alert failed", { error: String(err) });
  }
}

// ---------------------------------------------------------------------------
// RAG answering (with conversation memory + optional client context)
// ---------------------------------------------------------------------------

async function ragAnswer(opts: {
  business: Business;
  convo: Conversation;
  question: string;
  client: ClientWithRow | null;
}): Promise<{ reply: string; grounded: boolean }> {
  const queryEmbedding = await embedText(opts.question);
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.rpc("match_knowledge_chunks", {
    query_embedding: queryEmbedding,
    match_business_id: opts.business.id,
    match_count: TOP_K,
  });
  if (error) throw new Error(`Retrieval failed: ${error.message}`);

  const matches = (data ?? []) as MatchedChunk[];
  const relevant = matches.filter((m) => m.similarity >= MIN_SIMILARITY);

  // For known clients, their own record is always valid context — it lets the
  // bot answer "when does my membership end?" or "what's my schedule?".
  const clientContext = opts.client
    ? [
        `About this customer (from the trainer's client sheet):`,
        `Name: ${opts.client.name || "unknown"} | Status: ${opts.client.status}`,
        `Package: ${opts.client.package || "—"} | Monthly fee: ${opts.client.fee || "—"}`,
        `Membership: ${opts.client.membershipStart || "?"} to ${opts.client.membershipEnd || "?"} | Next payment due: ${opts.client.paymentDue || "—"}`,
        `Schedule: ${opts.client.workoutDays || "—"} at ${opts.client.sessionTime || "—"} (${opts.client.workoutSplit || "no split set"})`,
        `Goal: ${opts.client.goal || "—"} | Injuries/medical: ${opts.client.injuries || "—"}`,
      ].join("\n")
    : "";

  if (relevant.length === 0 && !opts.client) {
    return { reply: "", grounded: false };
  }

  const knowledge = relevant.map((m, i) => `[${i + 1}] ${m.content}`).join("\n\n");

  const persona =
    opts.business.system_persona?.trim() ||
    `You are the friendly WhatsApp assistant for ${opts.business.name}, a ${opts.business.type} business.`;

  const systemInstruction = [
    persona,
    "Answer using ONLY the information in the provided context and customer record.",
    "If the context does not contain the answer, say you're not sure and that the coach will reply personally — do NOT make up prices, schedules, or advice.",
    "NEVER give medical advice; anything medical goes to the coach personally.",
    "Keep replies short and warm, suitable for WhatsApp. Use the customer's language.",
    "Do not mention the words 'context', 'record', or 'documents'.",
  ].join(" ");

  const prompt = [
    "Recent conversation:",
    historyAsText(opts.convo),
    "",
    clientContext,
    "",
    "Business information:",
    knowledge || "(nothing relevant found)",
    "",
    `Customer's new message: ${opts.question}`,
    "",
    "Reply:",
  ].join("\n");

  const reply = await generateAnswer({ systemInstruction, prompt });
  return { reply, grounded: relevant.length > 0 || opts.client !== null };
}

// ---------------------------------------------------------------------------
// New-client onboarding flow
// ---------------------------------------------------------------------------

interface IntakeStep {
  state: ConversationState;
  question: string; // may contain {name}
  fields: string[]; // state_data keys this step fills
  hint: string; // what to extract from the reply
}

const INTAKE_FLOW: IntakeStep[] = [
  {
    state: "intake_name",
    question: "Awesome! Let's get you set up — first, what's your name?",
    fields: ["name"],
    hint: "the person's name",
  },
  {
    state: "intake_age",
    question: "Nice to meet you, {name}! How old are you?",
    fields: ["age"],
    hint: "age in years as digits, e.g. '27'",
  },
  {
    state: "intake_goal",
    question:
      "What's your main fitness goal? (weight loss / muscle gain / general fitness / something else)",
    fields: ["goal"],
    hint: "their fitness goal as a short phrase",
  },
  {
    state: "intake_injuries",
    question:
      "Any injuries, surgeries or medical conditions the coach should know about? (Reply 'none' if all good)",
    fields: ["injuries"],
    hint: "injuries or medical conditions, or 'None'",
  },
  {
    state: "intake_stats",
    question: "What's your height and weight? Rough numbers are fine (e.g. 170 cm, 68 kg).",
    fields: ["height", "weight"],
    hint: "height with unit (e.g. '170 cm'), weight with unit (e.g. '68 kg')",
  },
  {
    state: "intake_experience",
    question: "How much training experience do you have? (beginner / some experience / training for years)",
    fields: ["experience"],
    hint: "experience level as a short phrase",
  },
  {
    state: "intake_mode",
    question: "Would you prefer online coaching or in-person sessions?",
    fields: ["mode"],
    hint: "'Online' or 'In-person'",
  },
  {
    state: "intake_slot",
    question: "Last one — what time of day suits you best for workouts?",
    fields: ["preferredSlot"],
    hint: "preferred time slot, e.g. '6:30 AM' or 'evenings'",
  },
];

function fillTemplate(q: string, data: Record<string, string>): string {
  return q.replace(/\{(\w+)\}/g, (_, k) => data[k] ?? "");
}

function intakeStepFor(state: string): number {
  return INTAKE_FLOW.findIndex((s) => s.state === state);
}

/** Finish onboarding: write the client row, alert the trainer, thank the lead. */
async function completeIntake(opts: {
  phoneNumberId: string;
  from: string;
  business: Business;
  data: Record<string, string>;
}): Promise<string> {
  const client = emptyClient();
  Object.assign(client, {
    // Store digits only in the sheet ("+919..." → "919...") for clean matching.
    phone: opts.from.replace(/\D/g, ""),
    name: opts.data.name ?? "",
    status: "Lead",
    age: opts.data.age ?? "",
    goal: opts.data.goal ?? "",
    injuries: opts.data.injuries ?? "",
    height: opts.data.height ?? "",
    weight: opts.data.weight ?? "",
    experience: opts.data.experience ?? "",
    mode: opts.data.mode ?? "",
    preferredSlot: opts.data.preferredSlot ?? "",
    joined: todayIST(),
    notes: "Onboarded by WhatsApp assistant — trainer to confirm package & schedule.",
  });
  await addClient(client);

  await alertTrainer({
    phoneNumberId: opts.phoneNumberId,
    type: "Onboarding complete",
    client: `${client.name} (${opts.from})`,
    details: `Goal: ${client.goal} | Age: ${client.age} | ${client.mode}, prefers ${client.preferredSlot}. Injuries: ${client.injuries}. Added to the Clients sheet — confirm their package & first session.`,
  });

  return (
    `Perfect, ${client.name} — you're all set! 🎉 Here's what I've noted:\n` +
    `• Goal: ${client.goal}\n` +
    `• ${client.mode}, preferred time: ${client.preferredSlot}\n` +
    `• Experience: ${client.experience}\n\n` +
    `The coach has your details and will message you personally to confirm your plan and first session. 💪`
  );
}

// ---------------------------------------------------------------------------
// The task — one run per inbound WhatsApp message
// ---------------------------------------------------------------------------

export const answerQuestion = schemaTask({
  id: "answer-question",
  maxDuration: 180,
  schema: z
    .object({
      phoneNumberId: z.string().min(1), // which WhatsApp number received the message
      from: z.string().min(1), // customer's WhatsApp id (reply goes here)
      text: z.string().optional(), // the customer's message (if text)
      audioUrl: z.string().optional(), // Twilio media URL (if a voice note)
      messageId: z.string().optional(), // message id (for traceability)
    })
    .refine((v) => v.text || v.audioUrl, {
      message: "Provide either `text` or `audioUrl`.",
    }),
  run: async (payload) => {
    // 1. Route the message to the right business.
    const business = await getBusinessByPhoneNumberId(payload.phoneNumberId);
    if (!business) {
      throw new Error(
        `No business is mapped to phone_number_id ${payload.phoneNumberId}. ` +
          `Add a row in "businesses" with this whatsapp_phone_number_id.`
      );
    }

    // 2. Voice note? Transcribe it first, then treat it as text.
    let text = payload.text ?? "";
    let wasVoiceNote = false;
    if (!text && payload.audioUrl) {
      const media = await downloadWhatsAppMedia(payload.audioUrl);
      text = await transcribeAudio({
        base64Audio: media.base64,
        mimeType: media.mimeType,
      });
      wasVoiceNote = true;
      logger.info("Voice note transcribed", { length: text.length });
    }

    // Canonical phone key: digits only. Twilio delivers "+9198…" but the sheet
    // and the evening digest store "9198…"; normalizing here keeps the
    // conversation-state row consistent across inbound replies and bot-initiated
    // messages (otherwise check-in / session-confirm replies never match).
    const from = payload.from.replace(/\D/g, "");

    // 3. Load memory/state and the client's sheet row (if they have one).
    const convo = await getConversation(business.id, from);
    const client = await findClientByPhone(from);
    const isFirstContact = convo.messages.length === 0 && !client;

    logger.info("Routing message", {
      business: business.name,
      state: convo.state,
      knownClient: client ? client.name : null,
      wasVoiceNote,
    });

    let reply: string;
    let nextState: ConversationState = "idle";
    let nextData: Record<string, string> = {};

    // ------------------------------------------------------------------
    // A. Reply to a check-in question ("how did Push Day go? rate 1–5")
    // ------------------------------------------------------------------
    if (convo.state === "awaiting_checkin" && client) {
      const parsed = await generateJson<{
        isCheckInReply: boolean;
        rating: number | null;
        notes: string;
        mentionsPainOrInjury: boolean;
      }>({
        systemInstruction:
          'The assistant asked a gym client to rate yesterday\'s workout 1-5 and share how it felt. Decide if the customer\'s message answers that. Return JSON: {"isCheckInReply": boolean, "rating": number|null, "notes": string, "mentionsPainOrInjury": boolean}. "notes" = any detail beyond the number (empty string if none).',
        prompt: `Customer's message: ${text}`,
      });

      if (parsed.isCheckInReply && parsed.rating) {
        const workout = convo.state_data.workout || "workout";
        await appendCheckIn({
          date: todayIST(),
          phone: from,
          name: client.name,
          workout,
          rating: String(parsed.rating),
          notes: parsed.notes,
        });

        // Streak: consecutive check-ins bump it, a gap resets it.
        const yesterday = new Date(Date.now() - 86400000).toLocaleDateString(
          "en-CA",
          { timeZone: "Asia/Kolkata" }
        );
        const prevStreak = parseInt(client.streak || "0", 10) || 0;
        const continues =
          client.lastCheckIn === yesterday || client.lastCheckIn === todayIST();
        client.streak = String(continues ? prevStreak + 1 : 1);
        client.lastCheckIn = todayIST();
        await updateClient(client);

        if (parsed.mentionsPainOrInjury) {
          await alertTrainer({
            phoneNumberId: payload.phoneNumberId,
            type: "Injury flag",
            client: `${client.name} (${from})`,
            details: `After ${workout}: "${parsed.notes}" — review before their next session.`,
          });
        }

        reply =
          `${parsed.rating}/5 logged 🔥 That's ${client.streak} check-in${client.streak === "1" ? "" : "s"} in a row.` +
          (parsed.mentionsPainOrInjury
            ? ` I've flagged your note for the coach to look at before your next session.`
            : ` Keep it up, ${client.name}!`);
        await saveTurn(convo, { customerText: text, assistantText: reply, state: "idle", stateData: {} });
        await sendWhatsAppMessage({ phoneNumberId: payload.phoneNumberId, to: from, text: reply });
        return { handled: "checkin", rating: parsed.rating };
      }
      // Not actually a check-in answer — fall through to normal Q&A below.
    }

    // ------------------------------------------------------------------
    // B. Reply to a session reminder ("reply YES to confirm")
    // ------------------------------------------------------------------
    if (convo.state === "awaiting_confirm" && client) {
      const intent = await generateJson<{ intent: "confirm" | "reschedule" | "other" }>({
        systemInstruction:
          'The assistant asked a gym client to confirm tomorrow\'s session (YES) or ask to move it. Classify the customer\'s message. Return JSON: {"intent": "confirm"|"reschedule"|"other"}.',
        prompt: `Customer's message: ${text}`,
      });

      if (intent.intent === "confirm") {
        reply = `Locked in ✅ See you at ${convo.state_data.sessionTime || "your session"} — rest well tonight!`;
        await alertTrainer({
          phoneNumberId: payload.phoneNumberId,
          type: "Session response",
          client: `${client.name} (${from})`,
          details: `Confirmed tomorrow's session (${convo.state_data.sessionTime || ""}).`,
        });
        await saveTurn(convo, { customerText: text, assistantText: reply, state: "idle", stateData: {} });
        await sendWhatsAppMessage({ phoneNumberId: payload.phoneNumberId, to: from, text: reply });
        return { handled: "session-confirm" };
      }
      if (intent.intent === "reschedule") {
        reply = `No problem — I've told the coach you'd like to move tomorrow's session. They'll message you to fix a new time. 👍`;
        await alertTrainer({
          phoneNumberId: payload.phoneNumberId,
          type: "Session response",
          client: `${client.name} (${from})`,
          details: `Wants to RESCHEDULE tomorrow's session. Their message: "${text}"`,
        });
        await saveTurn(convo, { customerText: text, assistantText: reply, state: "idle", stateData: {} });
        await sendWhatsAppMessage({ phoneNumberId: payload.phoneNumberId, to: from, text: reply });
        return { handled: "session-reschedule" };
      }
      // "other" → fall through to normal Q&A.
    }

    // ------------------------------------------------------------------
    // C. Onboarding: we offered, they responded
    // ------------------------------------------------------------------
    if (convo.state === "offer_onboarding") {
      const intent = await generateJson<{ intent: "yes" | "no" | "question" }>({
        systemInstruction:
          'The assistant asked a prospective gym client if they\'d like to sign up / get set up. Classify their response. Return JSON: {"intent": "yes"|"no"|"question"}.',
        prompt: `Customer's message: ${text}`,
      });

      if (intent.intent === "yes") {
        const step = INTAKE_FLOW[0];
        reply = fillTemplate(step.question, {});
        await saveTurn(convo, { customerText: text, assistantText: reply, state: step.state, stateData: {} });
        await sendWhatsAppMessage({ phoneNumberId: payload.phoneNumberId, to: from, text: reply });
        return { handled: "intake-start" };
      }
      if (intent.intent === "no") {
        reply = `No worries at all! I'm here whenever you have questions. 😊`;
        await saveTurn(convo, { customerText: text, assistantText: reply, state: "idle", stateData: {} });
        await sendWhatsAppMessage({ phoneNumberId: payload.phoneNumberId, to: from, text: reply });
        return { handled: "intake-declined" };
      }
      // A question → answer it below, then keep the offer open.
      nextState = "offer_onboarding";
    }

    // ------------------------------------------------------------------
    // D. Onboarding: mid-intake answers
    // ------------------------------------------------------------------
    const stepIdx = intakeStepFor(convo.state);
    if (stepIdx >= 0) {
      const step = INTAKE_FLOW[stepIdx];
      const extraction = await generateJson<{
        answered: boolean;
        isQuestion: boolean;
        values: Record<string, string>;
      }>({
        systemInstruction:
          `The assistant asked a new gym client: "${fillTemplate(step.question, convo.state_data)}". ` +
          `From the customer's reply, extract: ${step.fields.join(", ")} (${step.hint}). ` +
          `Return JSON: {"answered": boolean, "isQuestion": boolean, "values": {${step.fields.map((f) => `"${f}": string`).join(", ")}}}. ` +
          `"answered" = the reply provides the requested info. "isQuestion" = the reply is instead a question for the business.`,
        prompt: `Customer's reply: ${text}`,
      });

      if (extraction.answered) {
        const data = { ...convo.state_data, ...extraction.values };
        const next = INTAKE_FLOW[stepIdx + 1];
        if (next) {
          reply = fillTemplate(next.question, data);
          await saveTurn(convo, { customerText: text, assistantText: reply, state: next.state, stateData: data });
        } else {
          reply = await completeIntake({
            phoneNumberId: payload.phoneNumberId,
            from: from,
            business,
            data,
          });
          await saveTurn(convo, { customerText: text, assistantText: reply, state: "idle", stateData: {} });
        }
        await sendWhatsAppMessage({ phoneNumberId: payload.phoneNumberId, to: from, text: reply });
        return { handled: `intake:${step.state}`, complete: !INTAKE_FLOW[stepIdx + 1] };
      }

      if (extraction.isQuestion) {
        // Answer their question, then gently return to the intake.
        const rag = await ragAnswer({ business, convo, question: text, client });
        const answer = rag.grounded
          ? rag.reply
          : `Good question — I'll let the coach answer that one personally.`;
        reply = `${answer}\n\nAnd back to your setup — ${fillTemplate(step.question, convo.state_data)}`;
        await saveTurn(convo, { customerText: text, assistantText: reply, state: step.state });
        await sendWhatsAppMessage({ phoneNumberId: payload.phoneNumberId, to: from, text: reply });
        return { handled: `intake-question:${step.state}` };
      }

      // Couldn't parse — re-ask the same question.
      reply = `Sorry, I didn't quite catch that. ${fillTemplate(step.question, convo.state_data)}`;
      await saveTurn(convo, { customerText: text, assistantText: reply, state: step.state });
      await sendWhatsAppMessage({ phoneNumberId: payload.phoneNumberId, to: from, text: reply });
      return { handled: `intake-retry:${step.state}` };
    }

    // ------------------------------------------------------------------
    // E. Normal Q&A (known client or new lead), with memory
    // ------------------------------------------------------------------
    const rag = await ragAnswer({ business, convo, question: text, client });

    if (rag.grounded) {
      reply = rag.reply;
    } else {
      // Honest fallback — and the trainer actually gets told this time.
      reply = `Thanks for your message! I don't have that information on hand, but I've passed it to the ${business.name} team — you'll get a personal reply shortly. 🙏`;
      await alertTrainer({
        phoneNumberId: payload.phoneNumberId,
        type: "Needs you",
        client: client ? `${client.name} (${from})` : from,
        details: `Couldn't answer: "${text}" — they were told you'll reply personally.`,
      });
    }

    // Brand-new person? Offer onboarding and let the trainer know a lead came in.
    if (!client) {
      if (convo.state !== "offer_onboarding") {
        reply += `\n\nBy the way — if you'd like to train with us, I can get you set up right here in 2 minutes. Interested? 💪`;
        nextState = "offer_onboarding";
      }
      if (isFirstContact) {
        await alertTrainer({
          phoneNumberId: payload.phoneNumberId,
          type: "New lead",
          client: from,
          details: `First message: "${text}"`,
        });
      }
    }

    await saveTurn(convo, {
      customerText: text,
      assistantText: reply,
      state: nextState,
      stateData: nextData,
    });
    await sendWhatsAppMessage({
      phoneNumberId: payload.phoneNumberId,
      to: from,
      text: reply,
    });

    logger.info("Reply sent", { business: business.name, to: from });
    return { handled: "qa", grounded: rag.grounded, newLead: isFirstContact };
  },
});
