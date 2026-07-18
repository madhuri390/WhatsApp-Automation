// Twilio WhatsApp API — sending replies and downloading voice notes.
//
// Uses the Twilio Sandbox for WhatsApp during development (join the sandbox
// from your phone first), or a Twilio-registered WhatsApp sender in production.
//
// Conventions:
//   - `phoneNumberId` = the business's WhatsApp number in E.164 ("+14155238886").
//     Same field the Meta version used, so tasks didn't have to change shape.
//   - `to` = the customer's number, "+919..." or bare digits — both accepted.

function getTwilioAuth(): { sid: string; header: string } {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  if (!sid) throw new Error("TWILIO_ACCOUNT_SID is not set");
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!token) throw new Error("TWILIO_AUTH_TOKEN is not set");
  return {
    sid,
    header: "Basic " + Buffer.from(`${sid}:${token}`).toString("base64"),
  };
}

/** "+91 98…", "9198…", "whatsapp:+9198…" → "whatsapp:+9198…" */
function toWhatsAppAddress(num: string): string {
  if (num.startsWith("whatsapp:")) return num;
  const digits = num.replace(/[^\d]/g, "");
  return `whatsapp:+${digits}`;
}

/** Send a plain text WhatsApp message. */
export async function sendWhatsAppMessage(opts: {
  phoneNumberId: string; // the business number the message is sent FROM
  to: string;
  text: string;
}): Promise<void> {
  const auth = getTwilioAuth();
  const from = opts.phoneNumberId || process.env.TWILIO_WHATSAPP_FROM;
  if (!from) throw new Error("TWILIO_WHATSAPP_FROM is not set");

  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${auth.sid}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: auth.header,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        From: toWhatsAppAddress(from),
        To: toWhatsAppAddress(opts.to),
        Body: opts.text,
      }),
    }
  );

  if (!res.ok) {
    // Note: never log the auth token. The error body is safe and useful.
    const body = await res.text();
    throw new Error(`Twilio send failed (${res.status}): ${body}`);
  }
}

/**
 * Download a media attachment (e.g. a voice note) from a Twilio media URL.
 * Twilio media URLs require the same Basic auth as the REST API.
 */
export async function downloadWhatsAppMedia(
  mediaUrl: string
): Promise<{ base64: string; mimeType: string }> {
  const auth = getTwilioAuth();
  const res = await fetch(mediaUrl, {
    headers: { Authorization: auth.header },
  });
  if (!res.ok) {
    throw new Error(`Twilio media download failed (${res.status})`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  const contentType = res.headers.get("content-type") ?? "audio/ogg";
  return {
    base64: buffer.toString("base64"),
    mimeType: contentType.split(";")[0].trim(),
  };
}
