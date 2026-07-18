// Google Sheets — the trainer-facing client database.
//
// One spreadsheet per trainer (GOOGLE_SHEET_ID) with three tabs:
//   Clients  — one row per client/lead: details, schedule, membership, payments
//   CheckIns — append-only log of workout check-ins
//   Alerts   — append-only log of everything the trainer was alerted about
//
// The trainer can open and edit the sheet freely; the bot reads it fresh on
// every run, so edits take effect immediately.
import { JWT } from "google-auth-library";

const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";

export const CLIENTS_TAB = "Clients";
export const CHECKINS_TAB = "CheckIns";
export const ALERTS_TAB = "Alerts";

// Column order of the Clients tab. The `key` names match the Client interface.
// If you add a column, add it at the END so existing rows stay aligned.
export const CLIENT_COLUMNS = [
  { header: "Phone", key: "phone" },
  { header: "Name", key: "name" },
  { header: "Status", key: "status" }, // Lead | Pending | Active | Paused | Ended
  { header: "Age", key: "age" },
  { header: "Goal", key: "goal" },
  { header: "Injuries / Medical", key: "injuries" },
  { header: "Height", key: "height" },
  { header: "Weight", key: "weight" },
  { header: "Experience", key: "experience" },
  { header: "Mode", key: "mode" }, // Online | In-person
  { header: "Preferred Slot", key: "preferredSlot" },
  { header: "Workout Days", key: "workoutDays" }, // e.g. "Mon,Wed,Fri"
  { header: "Session Time", key: "sessionTime" }, // e.g. "6:30 AM"
  { header: "Workout Split", key: "workoutSplit" }, // e.g. "Mon:Push, Wed:Pull, Fri:Legs"
  { header: "Package", key: "package" },
  { header: "Monthly Fee", key: "fee" },
  { header: "Membership Start", key: "membershipStart" }, // YYYY-MM-DD
  { header: "Membership End", key: "membershipEnd" }, // YYYY-MM-DD
  { header: "Payment Due", key: "paymentDue" }, // YYYY-MM-DD
  { header: "Last Payment", key: "lastPayment" }, // YYYY-MM-DD
  { header: "Last Check-in", key: "lastCheckIn" }, // YYYY-MM-DD
  { header: "Streak", key: "streak" },
  { header: "Joined", key: "joined" }, // YYYY-MM-DD
  { header: "Notes", key: "notes" },
] as const;

type ClientKey = (typeof CLIENT_COLUMNS)[number]["key"];

/** A client as stored in the Clients tab. All values are strings (sheet cells). */
export type Client = Record<ClientKey, string>;

/** A client plus which sheet row it lives on (1-based, header = row 1). */
export interface ClientWithRow extends Client {
  rowIndex: number;
}

const CHECKIN_HEADERS = ["Date", "Phone", "Name", "Workout", "Rating (1-5)", "Notes"];
const ALERT_HEADERS = ["Timestamp", "Type", "Client", "Details"];

// ---------------------------------------------------------------------------
// Auth + low-level API helpers
// ---------------------------------------------------------------------------

function getSheetId(): string {
  const id = process.env.GOOGLE_SHEET_ID;
  if (!id) throw new Error("GOOGLE_SHEET_ID is not set");
  return id;
}

let jwtClient: JWT | null = null;

async function getToken(): Promise<string> {
  if (!jwtClient) {
    const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
    if (!email) throw new Error("GOOGLE_SERVICE_ACCOUNT_EMAIL is not set");
    const rawKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY;
    if (!rawKey) throw new Error("GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY is not set");

    jwtClient = new JWT({
      email,
      // .env stores the key on one line with literal "\n" — restore newlines.
      key: rawKey.replace(/\\n/g, "\n"),
      scopes: ["https://www.googleapis.com/auth/spreadsheets"],
    });
  }
  const { token } = await jwtClient.getAccessToken();
  if (!token) throw new Error("Failed to get Google Sheets access token");
  return token;
}

async function sheetsFetch(path: string, init?: RequestInit): Promise<any> {
  const token = await getToken();
  const res = await fetch(`${SHEETS_API}/${getSheetId()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Sheets API ${res.status} on ${path}: ${body}`);
  }
  return res.json();
}

async function getRows(tab: string): Promise<string[][]> {
  const data = await sheetsFetch(`/values/${encodeURIComponent(tab)}`);
  return (data.values ?? []) as string[][];
}

async function appendRow(tab: string, values: string[]): Promise<void> {
  await sheetsFetch(
    `/values/${encodeURIComponent(tab)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    { method: "POST", body: JSON.stringify({ values: [values] }) }
  );
}

function columnLetter(n: number): string {
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

async function updateRowValues(
  tab: string,
  rowIndex: number,
  values: string[]
): Promise<void> {
  const range = `${tab}!A${rowIndex}:${columnLetter(values.length)}${rowIndex}`;
  await sheetsFetch(
    `/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    { method: "PUT", body: JSON.stringify({ values: [values] }) }
  );
}

// ---------------------------------------------------------------------------
// Setup — create missing tabs and header rows (idempotent)
// ---------------------------------------------------------------------------

export async function ensureSheetStructure(): Promise<string[]> {
  const meta = await sheetsFetch("?fields=sheets.properties.title");
  const existing: string[] = (meta.sheets ?? []).map(
    (s: any) => s.properties.title
  );

  const wanted: Array<{ tab: string; headers: string[] }> = [
    { tab: CLIENTS_TAB, headers: CLIENT_COLUMNS.map((c) => c.header) },
    { tab: CHECKINS_TAB, headers: CHECKIN_HEADERS },
    { tab: ALERTS_TAB, headers: ALERT_HEADERS },
  ];

  const created: string[] = [];
  for (const { tab, headers } of wanted) {
    if (!existing.includes(tab)) {
      await sheetsFetch(":batchUpdate", {
        method: "POST",
        body: JSON.stringify({
          requests: [{ addSheet: { properties: { title: tab } } }],
        }),
      });
      created.push(tab);
    }
    const rows = await getRows(tab);
    if (rows.length === 0) {
      await appendRow(tab, headers);
    }
  }
  return created;
}

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------

function rowToClient(row: string[], rowIndex: number): ClientWithRow {
  const client = {} as ClientWithRow;
  CLIENT_COLUMNS.forEach((col, i) => {
    (client as any)[col.key] = (row[i] ?? "").toString().trim();
  });
  client.rowIndex = rowIndex;
  return client;
}

function clientToRow(client: Client): string[] {
  return CLIENT_COLUMNS.map((col) => client[col.key] ?? "");
}

/** Last 10 digits — tolerates "+91 98…", "9198…", "98…" all matching. */
function phoneKey(phone: string): string {
  return phone.replace(/\D/g, "").slice(-10);
}

export async function listClients(): Promise<ClientWithRow[]> {
  const rows = await getRows(CLIENTS_TAB);
  // Row 1 is the header; sheet rows are 1-based.
  return rows
    .slice(1)
    .map((row, i) => rowToClient(row, i + 2))
    .filter((c) => c.phone !== "");
}

export async function findClientByPhone(
  phone: string
): Promise<ClientWithRow | null> {
  const clients = await listClients();
  const key = phoneKey(phone);
  return clients.find((c) => phoneKey(c.phone) === key) ?? null;
}

export function emptyClient(): Client {
  const c = {} as Client;
  for (const col of CLIENT_COLUMNS) c[col.key] = "";
  return c;
}

export async function addClient(client: Client): Promise<void> {
  await appendRow(CLIENTS_TAB, clientToRow(client));
}

/** Overwrite a client's whole row with updated values. */
export async function updateClient(client: ClientWithRow): Promise<void> {
  await updateRowValues(CLIENTS_TAB, client.rowIndex, clientToRow(client));
}

// ---------------------------------------------------------------------------
// Logs
// ---------------------------------------------------------------------------

export async function appendCheckIn(entry: {
  date: string;
  phone: string;
  name: string;
  workout: string;
  rating: string;
  notes: string;
}): Promise<void> {
  await appendRow(CHECKINS_TAB, [
    entry.date,
    entry.phone,
    entry.name,
    entry.workout,
    entry.rating,
    entry.notes,
  ]);
}

export type AlertType =
  | "New lead"
  | "Needs you"
  | "Injury flag"
  | "Client quiet"
  | "Payment due"
  | "Membership expiring"
  | "Session response"
  | "Onboarding complete";

export async function appendAlert(entry: {
  timestamp: string;
  type: AlertType;
  client: string;
  details: string;
}): Promise<void> {
  await appendRow(ALERTS_TAB, [
    entry.timestamp,
    entry.type,
    entry.client,
    entry.details,
  ]);
}
