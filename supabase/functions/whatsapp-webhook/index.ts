// Supabase Edge Function — the public webhook Twilio calls for WhatsApp.
//
// Twilio sends ONE application/x-www-form-urlencoded POST per inbound message:
//   From        "whatsapp:+919876543210"  (the customer)
//   To          "whatsapp:+14155238886"   (your Twilio/sandbox number)
//   Body        the text (empty for pure media messages)
//   MessageSid  unique message id (used as idempotency key)
//   NumMedia    "0" | "1" | ...
//   MediaUrl0 / MediaContentType0   first attachment (voice notes are audio/ogg)
//
// This function stays deliberately tiny: it hands the message to the
// Trigger.dev "answer-question" task and immediately returns empty TwiML.
// All heavy work (RAG, Gemini, sending the reply) happens in Trigger.dev.
//
// Deploy with:  supabase functions deploy whatsapp-webhook --no-verify-jwt
//
// Required secrets (set with `supabase secrets set ...`):
//   TRIGGER_SECRET_KEY      — Trigger.dev secret key (tr_prod_... in production)
//   TRIGGER_API_URL         — optional; defaults to https://api.trigger.dev
//
// NOTE: for production, validate the X-Twilio-Signature header so only Twilio
// can call this URL. Skipped in the demo for simplicity.

const TRIGGER_SECRET_KEY = Deno.env.get("TRIGGER_SECRET_KEY") ?? "";
const TRIGGER_API_URL =
  Deno.env.get("TRIGGER_API_URL") ?? "https://api.trigger.dev";

// Empty TwiML = "received, no synchronous reply" (we reply via the REST API).
const EMPTY_TWIML = new Response(
  '<?xml version="1.0" encoding="UTF-8"?><Response></Response>',
  { status: 200, headers: { "Content-Type": "text/xml" } }
);

async function triggerAnswer(payload: {
  phoneNumberId: string;
  from: string;
  text?: string;
  audioUrl?: string;
  messageId: string;
}): Promise<void> {
  const res = await fetch(
    `${TRIGGER_API_URL}/api/v1/tasks/answer-question/trigger`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${TRIGGER_SECRET_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        payload,
        // The Twilio MessageSid is globally unique, so this guarantees we
        // never answer the same message twice even if Twilio retries.
        options: { idempotencyKey: payload.messageId },
      }),
    }
  );

  if (!res.ok) {
    const body = await res.text();
    console.error(`Failed to trigger answer-question (${res.status}): ${body}`);
  }
}

Deno.serve(async (req) => {
  // Simple health check (Twilio doesn't do a verification handshake).
  if (req.method === "GET") {
    return new Response("OK", { status: 200 });
  }

  if (req.method === "POST") {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return new Response("Bad Request", { status: 400 });
    }

    try {
      const get = (k: string) => (form.get(k) ?? "").toString();
      const from = get("From").replace("whatsapp:", "");
      const to = get("To").replace("whatsapp:", "");
      const body = get("Body").trim();
      const messageId = get("MessageSid");
      const numMedia = parseInt(get("NumMedia") || "0", 10);
      const mediaType = get("MediaContentType0");
      const mediaUrl = get("MediaUrl0");

      if (from && to && messageId) {
        if (numMedia > 0 && mediaType.startsWith("audio") && mediaUrl) {
          // Voice note — transcription happens in the task.
          await triggerAnswer({
            phoneNumberId: to,
            from,
            audioUrl: mediaUrl,
            messageId,
          });
        } else if (body) {
          await triggerAnswer({
            phoneNumberId: to,
            from,
            text: body,
            messageId,
          });
        }
        // Other media (images, stickers, locations) is ignored for now.
      }
    } catch (err) {
      // Always 200 so Twilio doesn't mark the webhook as failing; log it.
      console.error("Error handling webhook:", err);
    }

    return EMPTY_TWIML.clone();
  }

  return new Response("Method Not Allowed", { status: 405 });
});
