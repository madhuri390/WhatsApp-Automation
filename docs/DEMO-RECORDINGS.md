# FitReply — Demo Recordings & Full Conversation Scripts

Everything you need to screen-record the demo. Each **clip** below is one recording.
Grab them all, then cut the highlights into a 45–60s video (and keep the full versions
for a longer "how it works" video and for reels).

## Before you record (setup)

- **Two WhatsApp numbers**: one is the **prospect/client** (e.g. your second phone or a
  friend's, joined to the Twilio sandbox); one is the **trainer** (`TRAINER_WHATSAPP`,
  where alerts land). Some clips show both — record each phone separately, cut together later.
- **Laptop** with the **Google Sheet** open (Clients + Alerts + CheckIns tabs) for the
  "it logged automatically" shots.
- **Reset to a clean slate** so onboarding records fresh (no leftover test rows / states).
  Ask Claude: *"reset the demo data"* — it clears the test client + conversation state so
  "Ananya" onboards from scratch.
- Phone on **Do Not Disturb**; screen-record at the highest quality your phone allows.
- The dev server must be running (`npx trigger.dev@4.4.6 dev`) so the live bot responds.

Bot replies are AI-generated, so wording will vary slightly from the samples below — the
*meaning* stays the same. Type the **client** lines exactly; the bot fills in the rest.

---

## Clip 0 — The problem (no WhatsApp needed)

Screen-record the **animated Scene 1** page (the white WhatsApp inbox with messages piling
up). Press `H` to hide controls, `R` to play, capture ~8 seconds.
*Shows: the trainer drowning in late-night client messages.*

---

## Clip 1 — Instant lead reply (the hook)

**Record:** client phone. **~10s.**
*Shows: a new lead answered in seconds, 24/7, with real prices.*

> **Client:** Hi! Saw your Instagram 🔥 do you do online coaching? how much?
>
> **Bot:** Hey! 👋 Yes — Coach Arjun coaches online. Plans start at **₹4,500/month**: a
> custom workout plan, a custom diet plan, and a weekly video check-in call. Want a free
> 15-min intro call with Arjun to get started? 💪

---

## Clip 2 — Auto-onboarding (continue the same chat)

**Record:** client phone (speed this up 2× in editing). **~12s.**
*Shows: the bot signs the client up on its own.*

> **Client:** That sounds great, yes I'm interested
>
> **Bot:** Awesome! Let's get you set up — first, what's your name?
>
> **Client:** Ananya
>
> **Bot:** Nice to meet you, Ananya! How old are you?
>
> **Client:** 27
>
> **Bot:** What's your main fitness goal? (weight loss / muscle gain / general fitness / something else)
>
> **Client:** Fat loss mainly
>
> **Bot:** Any injuries, surgeries or medical conditions the coach should know about? (Reply 'none' if all good)
>
> **Client:** None
>
> **Bot:** What's your height and weight? Rough numbers are fine (e.g. 170 cm, 68 kg).
>
> **Client:** 162 cm, 64 kg
>
> **Bot:** How much training experience do you have? (beginner / some experience / training for years)
>
> **Client:** Beginner
>
> **Bot:** Would you prefer online coaching or in-person sessions?
>
> **Client:** Online
>
> **Bot:** Last one — what time of day suits you best for workouts?
>
> **Client:** Early mornings
>
> **Bot:** Perfect, Ananya — you're all set! 🎉 Goal: fat loss · Online, early mornings ·
> Beginner. The coach has your details and will message you personally to confirm your plan
> and first session. 💪

---

## Clip 3 — It lands in the sheet by itself

**Record:** laptop, Google Sheet **Clients** tab. **~6s.**
*Shows: no data entry — the new client appears automatically.*

Have the Clients tab visible, then hit refresh — the **Ananya** row is there (name, age,
goal, injuries, mode, slot, joined date). This is the most convincing "it's real" shot;
give it an extra beat.

---

## Clip 4 — It remembers & knows each client

**Record:** client phone (as the now-known client). **~12s.**
*Shows: memory across messages + answers from the client's own record.*

> **Client:** How much is in-person training?
>
> **Bot:** In-person personal training is **₹8,000/month** for 12 sessions (3 per week) at
> Iron Temple Gym, HSR Layout. Want me to check slot timings?
>
> **Client:** and what time slots?    ← (note: no context repeated — proves it remembered)
>
> **Bot:** Sessions run 6:00, 6:30 and 7:30 AM, and 6:00 & 7:00 PM, Monday–Saturday. Which
> works best for you?
>
> **Client:** when is my payment due?
>
> **Bot:** Your next payment is due on **[date from your sheet]** — you can pay via UPI to
> coacharjun@upi. 🙏

---

## Clip 5 — Evening check-in + injury flag (the retention wow)

**Record:** client phone AND trainer phone (+ Alerts tab). **~14s.**
*Shows: daily accountability, and the bot escalating an injury to the trainer.*

1. Trigger the **evening-digest** (dashboard) so the client gets the check-in.

> **Bot:** Hi Ananya! How did Legs go today? Rate it 1–5 and tell me how it felt 👊
>
> **Client:** 3, my knee really hurt today
>
> **Bot:** 3/5 logged 🔥 That's another check-in in a row. I've flagged your note about your
> knee for the coach to look at before your next session.

2. Cut to the **trainer phone**:

> **🔔 Injury flag — Ananya (…):** After Legs: "my knee really hurt today" — review before
> their next session.

3. Cut to the **CheckIns** + **Alerts** tabs showing the logged rows.

---

## Clip 6 — Session reminder + one-tap confirm (no-show killer)

**Record:** client phone + trainer phone. **~10s.**
*Shows: automatic reminders that stop no-shows.*

(Set the client to a tomorrow-only workout first, then trigger the digest — ask Claude to
"set up the session-confirm test".)

> **Bot:** Hi Ananya! Reminder: Pull tomorrow at 6:30 AM. Reply **YES** to confirm or
> **MOVE** to reschedule.
>
> **Client:** YES
>
> **Bot:** Locked in ✅ See you at 6:30 AM — rest well tonight!

Trainer phone:

> **🔔 Session response — Ananya confirmed tomorrow's session (6:30 AM).**

---

## Clip 7 — It never makes things up (trust)

**Record:** client phone + trainer phone. **~10s.**
*Shows: honest boundaries — no fake medical advice, escalates to the human.*

> **Client:** Can you train my mother? She had a knee replacement 6 months ago
>
> **Bot:** That deserves Arjun's personal attention — I won't guess on anything medical.
> I've passed your question to him and he'll reply to you personally within a couple of
> hours 🙏

Trainer phone:

> **🔔 Needs you — Ananya:** Couldn't answer: "train my mother… knee replacement" — they
> were told you'll reply personally.

---

## Clip 8 — Voice notes (optional, but a great differentiator)

**Record:** client phone. **~8s.**
*Shows: clients can just talk — no typing.*

> **Client:** 🎤 (voice note) "Hey, what's included in the online coaching plan again?"
>
> **Bot:** For online coaching (₹4,500/month) you get a custom workout plan, a custom diet
> plan, and a weekly video check-in call — plus WhatsApp support for form checks between
> sessions. 💪

---

## Clip 9 — The trainer's-eye view (optional closer)

**Record:** trainer phone. **~6s.**
*Shows: the trainer only gets pinged when a human is truly needed.*

Scroll the trainer's WhatsApp showing the stack of alerts (New lead, Injury flag, Session
confirmed, Payment due), then cut to the **Alerts** tab as the permanent log.

---

## Suggested 45-second cut (the one you send in DMs)

| Time | Clip | Caption |
|---|---|---|
| 0–8s | Clip 0 (problem) | "It's 11:47pm. Still answering clients." |
| 8–16s | Clip 1 (instant reply) | "Now this answers every lead in seconds — 24/7" |
| 16–24s | Clip 2 (onboarding, sped up) | "Signs them up automatically…" |
| 24–29s | Clip 3 (sheet) | "…straight into your client sheet" |
| 29–39s | Clip 5 (check-in + injury) | "Daily check-ins — and flags injuries to you" |
| 39–45s | Clip 9 or 7 (trainer alert) | "You get pinged only when it matters. You just train." |

Keep the full-length Clips 4, 6, 7, 8 for a longer "full walkthrough" video and for reels.

## Recording order (most efficient)

Record Clips 1→2→3 in one sitting (one continuous onboarding), then 4, then set up and
record 5, then 6, then 7, then 8. Do the trainer-phone/sheet cutaways right after each so
the alerts are fresh. Ask Claude to stage each scenario (reset, session-confirm setup,
check-in setup) as you go.
