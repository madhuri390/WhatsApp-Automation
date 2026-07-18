import { task, logger } from "@trigger.dev/sdk";
import { ensureSheetStructure, addClient, emptyClient } from "../../lib/sheets.js";

/**
 * One-time setup: creates the Clients / CheckIns / Alerts tabs (with header
 * rows) in the Google Sheet, and optionally a sample client so you can see
 * the format. Safe to re-run — it only creates what's missing.
 *
 * Run this once after sharing the sheet with the service account email.
 */
export const setupClientSheet = task({
  id: "setup-client-sheet",
  maxDuration: 120,
  run: async (payload: { withSampleClient?: boolean } = {}) => {
    const created = await ensureSheetStructure();
    logger.info("Sheet structure ensured", { createdTabs: created });

    if (payload.withSampleClient) {
      const sample = emptyClient();
      Object.assign(sample, {
        phone: "919800000000",
        name: "Rohit Sample",
        status: "Active",
        age: "28",
        goal: "Muscle gain",
        injuries: "None",
        height: "175 cm",
        weight: "72 kg",
        experience: "Intermediate",
        mode: "In-person",
        preferredSlot: "6:30 AM",
        workoutDays: "Mon,Wed,Fri",
        sessionTime: "6:30 AM",
        workoutSplit: "Mon:Push, Wed:Pull, Fri:Legs",
        package: "3-month PT",
        fee: "4500",
        membershipStart: "2026-07-01",
        membershipEnd: "2026-09-30",
        paymentDue: "2026-08-01",
        lastPayment: "2026-07-01",
        joined: "2026-07-01",
        notes: "Sample row — edit or delete. Dates are YYYY-MM-DD.",
      });
      await addClient(sample);
      logger.info("Sample client added");
    }

    return { createdTabs: created };
  },
});
