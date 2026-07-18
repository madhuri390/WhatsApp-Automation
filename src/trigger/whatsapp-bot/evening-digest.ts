import { schedules, logger } from "@trigger.dev/sdk";
import { sendWhatsAppMessage } from "../../lib/whatsapp.js";
import { listClients, appendAlert, type ClientWithRow } from "../../lib/sheets.js";
import { getBusinessByPhoneNumberId } from "../../lib/supabase.js";
import { setOutboundState } from "../../lib/conversation.js";

// How many days before an expiry/due date we start nudging.
const NUDGE_DAYS = 3;
// A client with no check-in for this many days gets flagged to the trainer.
const QUIET_DAYS = 5;

const TZ = "Asia/Kolkata";

function dateInIST(offsetDays = 0): string {
  return new Date(Date.now() + offsetDays * 86400000).toLocaleDateString(
    "en-CA",
    { timeZone: TZ }
  );
}

function weekdayInIST(offsetDays = 0): string {
  return new Date(Date.now() + offsetDays * 86400000).toLocaleDateString(
    "en-US",
    { weekday: "short", timeZone: TZ }
  ); // "Mon", "Tue", ...
}

/** Days from today (IST) until a YYYY-MM-DD date. Negative = overdue. */
function daysUntil(dateStr: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const target = Date.parse(dateStr);
  const today = Date.parse(dateInIST());
  if (Number.isNaN(target)) return null;
  return Math.round((target - today) / 86400000);
}

/** "Mon:Push, Wed:Pull" → { Mon: "Push", Wed: "Pull" } */
function parseSplit(split: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const part of split.split(",")) {
    const [day, workout] = part.split(":").map((s) => s.trim());
    if (day && workout) map[day] = workout;
  }
  return map;
}

function hasWorkoutOn(client: ClientWithRow, weekday: string): boolean {
  return client.workoutDays
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .includes(weekday.toLowerCase());
}

/**
 * The 7 PM daily digest. For every Active client it composes ONE WhatsApp
 * message combining, as applicable:
 *   • a check-in on today's workout ("rate it 1–5")
 *   • a reminder for tomorrow's session
 *   • membership-expiry and payment-due nudges (3 days out, and on/after the day)
 * It also flags quiet clients to the trainer and sends the trainer a summary.
 *
 * NOTE: WhatsApp only allows free-form business-initiated messages within 24h
 * of the customer's last message. Outside that window this send fails — in
 * production, register a Meta template message and switch to it. Failures are
 * logged per client and never stop the rest of the digest.
 */
export const eveningDigest = schedules.task({
  id: "evening-digest",
  // 13:30 UTC = 19:00 IST. India has no DST, so this never drifts. We schedule
  // in UTC rather than passing timezone: "Asia/Kolkata" because Trigger.dev
  // validates the tz name against Intl.supportedValuesOf, which on some ICU
  // builds only lists the alias "Asia/Calcutta" and rejects "Asia/Kolkata".
  // (The digest's own date math still uses Asia/Kolkata via toLocaleDateString.)
  cron: "30 13 * * *",
  maxDuration: 600,
  run: async () => {
    const phoneNumberId = process.env.TWILIO_WHATSAPP_FROM;
    if (!phoneNumberId) throw new Error("TWILIO_WHATSAPP_FROM is not set");
    const business = await getBusinessByPhoneNumberId(phoneNumberId);
    if (!business) {
      throw new Error(`No business mapped to phone_number_id ${phoneNumberId}`);
    }

    const clients = await listClients();
    const active = clients.filter(
      (c) => c.status.toLowerCase() === "active"
    );
    logger.info("Evening digest starting", {
      total: clients.length,
      active: active.length,
    });

    const today = weekdayInIST(0);
    const tomorrow = weekdayInIST(1);
    const trainerLines: string[] = [];
    let sent = 0;
    let failed = 0;

    for (const client of active) {
      try {
        const split = parseSplit(client.workoutSplit);
        const lines: string[] = [];
        let state: "awaiting_checkin" | "awaiting_confirm" | null = null;
        const stateData: Record<string, string> = {};

        // 1. Check-in on today's workout.
        if (hasWorkoutOn(client, today)) {
          const workout = split[today] || "today's workout";
          lines.push(
            `How did ${workout} go today? Rate it 1–5 and tell me how it felt 👊`
          );
          state = "awaiting_checkin";
          stateData.workout = workout;
        }

        // 2. Reminder for tomorrow's session.
        if (hasWorkoutOn(client, tomorrow)) {
          const workout = split[tomorrow] || "your session";
          const time = client.sessionTime || "your usual time";
          lines.push(
            state
              ? `Also — ${workout} tomorrow at ${time}. 💪`
              : `Reminder: ${workout} tomorrow at ${time}. Reply YES to confirm or MOVE to reschedule.`
          );
          if (!state) {
            state = "awaiting_confirm";
            stateData.sessionTime = time;
          }
        }

        // 3. Membership expiry nudge.
        const expiry = daysUntil(client.membershipEnd);
        if (expiry !== null && expiry <= NUDGE_DAYS) {
          lines.push(
            expiry > 0
              ? `Heads up: your membership ends in ${expiry} day${expiry === 1 ? "" : "s"} (${client.membershipEnd}). Want to renew? Just reply here!`
              : `Your membership ${expiry === 0 ? "ends today" : "has ended"} (${client.membershipEnd}). Reply here to renew and keep the momentum going! 🔁`
          );
          trainerLines.push(
            `⏳ ${client.name}: membership ${expiry > 0 ? `ends in ${expiry}d` : "EXPIRED"} (${client.membershipEnd})`
          );
          await appendAlert({
            timestamp: new Date().toISOString(),
            type: "Membership expiring",
            client: `${client.name} (${client.phone})`,
            details: `Membership end ${client.membershipEnd} (${expiry} days).`,
          });
        }

        // 4. Payment due nudge.
        const due = daysUntil(client.paymentDue);
        if (due !== null && due <= NUDGE_DAYS) {
          const fee = client.fee ? ` (${client.fee})` : "";
          lines.push(
            due > 0
              ? `Friendly reminder: your next payment${fee} is due on ${client.paymentDue}.`
              : `Your payment${fee} was due on ${client.paymentDue} — please clear it when you can. 🙏`
          );
          trainerLines.push(
            `💰 ${client.name}: payment ${due > 0 ? `due in ${due}d` : "OVERDUE"} (${client.paymentDue})`
          );
          await appendAlert({
            timestamp: new Date().toISOString(),
            type: "Payment due",
            client: `${client.name} (${client.phone})`,
            details: `Payment due ${client.paymentDue} (${due} days). Fee: ${client.fee || "?"}`,
          });
        }

        // 5. Quiet-client flag (trainer only — don't nag the client).
        const sinceCheckIn = daysUntil(client.lastCheckIn);
        if (
          client.workoutDays &&
          client.lastCheckIn &&
          sinceCheckIn !== null &&
          -sinceCheckIn >= QUIET_DAYS
        ) {
          trainerLines.push(
            `😶 ${client.name}: no check-in for ${-sinceCheckIn} days — worth a personal message?`
          );
          await appendAlert({
            timestamp: new Date().toISOString(),
            type: "Client quiet",
            client: `${client.name} (${client.phone})`,
            details: `Last check-in ${client.lastCheckIn} (${-sinceCheckIn} days ago).`,
          });
        }

        if (lines.length === 0) continue;

        const message = `Hi ${client.name}! ${lines.join("\n\n")}`;
        await sendWhatsAppMessage({
          phoneNumberId,
          to: client.phone,
          text: message,
        });
        await setOutboundState(business.id, client.phone, {
          assistantText: message,
          state: state ?? "idle",
          stateData,
        });
        sent++;
      } catch (err) {
        // Most likely: outside the 24h window without a template. Log & continue.
        failed++;
        logger.error("Digest send failed for client", {
          client: client.name,
          error: String(err),
        });
        trainerLines.push(`⚠️ Couldn't message ${client.name} (24h window? see logs)`);
      }
    }

    // 6. Trainer summary.
    const trainerNumber = process.env.TRAINER_WHATSAPP;
    if (trainerNumber && (sent > 0 || trainerLines.length > 0)) {
      const summary =
        `🌙 Evening digest — ${dateInIST()}\n` +
        `Messaged ${sent} client${sent === 1 ? "" : "s"}${failed ? `, ${failed} failed` : ""}.` +
        (trainerLines.length ? `\n\nNeeds your attention:\n${trainerLines.join("\n")}` : "");
      try {
        await sendWhatsAppMessage({
          phoneNumberId,
          to: trainerNumber,
          text: summary,
        });
      } catch (err) {
        logger.error("Trainer summary send failed", { error: String(err) });
      }
    }

    return { activeClients: active.length, sent, failed, flags: trainerLines };
  },
});
