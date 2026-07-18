// src/lib/sheets.ts
import { JWT } from "google-auth-library";
var SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
var CLIENTS_TAB = "Clients";
var CLIENT_COLUMNS = [
  { header: "Phone", key: "phone" },
  { header: "Name", key: "name" },
  { header: "Status", key: "status" },
  // Lead | Pending | Active | Paused | Ended
  { header: "Age", key: "age" },
  { header: "Goal", key: "goal" },
  { header: "Injuries / Medical", key: "injuries" },
  { header: "Height", key: "height" },
  { header: "Weight", key: "weight" },
  { header: "Experience", key: "experience" },
  { header: "Mode", key: "mode" },
  // Online | In-person
  { header: "Preferred Slot", key: "preferredSlot" },
  { header: "Workout Days", key: "workoutDays" },
  // e.g. "Mon,Wed,Fri"
  { header: "Session Time", key: "sessionTime" },
  // e.g. "6:30 AM"
  { header: "Workout Split", key: "workoutSplit" },
  // e.g. "Mon:Push, Wed:Pull, Fri:Legs"
  { header: "Package", key: "package" },
  { header: "Monthly Fee", key: "fee" },
  { header: "Membership Start", key: "membershipStart" },
  // YYYY-MM-DD
  { header: "Membership End", key: "membershipEnd" },
  // YYYY-MM-DD
  { header: "Payment Due", key: "paymentDue" },
  // YYYY-MM-DD
  { header: "Last Payment", key: "lastPayment" },
  // YYYY-MM-DD
  { header: "Last Check-in", key: "lastCheckIn" },
  // YYYY-MM-DD
  { header: "Streak", key: "streak" },
  { header: "Joined", key: "joined" },
  // YYYY-MM-DD
  { header: "Notes", key: "notes" }
];
function getSheetId() {
  const id = process.env.GOOGLE_SHEET_ID;
  if (!id) throw new Error("GOOGLE_SHEET_ID is not set");
  return id;
}
var jwtClient = null;
async function getToken() {
  if (!jwtClient) {
    const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
    if (!email) throw new Error("GOOGLE_SERVICE_ACCOUNT_EMAIL is not set");
    const rawKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY;
    if (!rawKey) throw new Error("GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY is not set");
    jwtClient = new JWT({
      email,
      // .env stores the key on one line with literal "\n" — restore newlines.
      key: rawKey.replace(/\\n/g, "\n"),
      scopes: ["https://www.googleapis.com/auth/spreadsheets"]
    });
  }
  const { token } = await jwtClient.getAccessToken();
  if (!token) throw new Error("Failed to get Google Sheets access token");
  return token;
}
async function sheetsFetch(path, init) {
  const token = await getToken();
  const res = await fetch(`${SHEETS_API}/${getSheetId()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...init?.headers ?? {}
    }
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Sheets API ${res.status} on ${path}: ${body}`);
  }
  return res.json();
}
async function getRows(tab) {
  const data = await sheetsFetch(`/values/${encodeURIComponent(tab)}`);
  return data.values ?? [];
}
function rowToClient(row, rowIndex) {
  const client = {};
  CLIENT_COLUMNS.forEach((col, i) => {
    client[col.key] = (row[i] ?? "").toString().trim();
  });
  client.rowIndex = rowIndex;
  return client;
}
async function listClients() {
  const rows = await getRows(CLIENTS_TAB);
  return rows.slice(1).map((row, i) => rowToClient(row, i + 2)).filter((c) => c.phone !== "");
}
export {
  listClients
};
