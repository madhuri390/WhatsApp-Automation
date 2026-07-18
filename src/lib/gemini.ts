import { GoogleGenAI } from "@google/genai";

// Free-tier Gemini models. gemini-embedding-001 outputs up to 3072 dims; we
// request 768 to match the vector(768) column in the database schema.
const EMBEDDING_MODEL = "gemini-embedding-001";
const GENERATION_MODEL = "gemini-2.5-flash";

/** Dimension of the embedding vectors — keep in sync with supabase/schema.sql. */
export const EMBEDDING_DIM = 768;

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
  return new GoogleGenAI({ apiKey });
}

/** Embed a single piece of text into a 768-dim vector. */
export async function embedText(text: string): Promise<number[]> {
  const ai = getClient();
  const res = await ai.models.embedContent({
    model: EMBEDDING_MODEL,
    contents: text,
    config: { outputDimensionality: EMBEDDING_DIM },
  });
  const values = res.embeddings?.[0]?.values;
  if (!values || values.length === 0) {
    throw new Error("Gemini returned an empty embedding");
  }
  return values;
}

/**
 * Embed many texts. Done sequentially to stay comfortably inside the free-tier
 * rate limits — FAQ knowledge bases are small, so this is plenty fast.
 */
export async function embedMany(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (const text of texts) {
    out.push(await embedText(text));
  }
  return out;
}

/**
 * Generate a grounded answer. `systemInstruction` sets the persona + rules;
 * `prompt` carries the retrieved context and the customer's question.
 */
export async function generateAnswer(opts: {
  systemInstruction: string;
  prompt: string;
}): Promise<string> {
  const ai = getClient();
  const res = await ai.models.generateContent({
    model: GENERATION_MODEL,
    contents: opts.prompt,
    config: {
      systemInstruction: opts.systemInstruction,
      // Low temperature → factual, less likely to embellish.
      temperature: 0.2,
      maxOutputTokens: 600,
    },
  });
  const text = res.text;
  if (!text || text.trim().length === 0) {
    throw new Error("Gemini returned no text");
  }
  return text.trim();
}

/**
 * Ask Gemini for a strict-JSON answer and parse it. Used to pull structured
 * facts out of free-form customer messages (an age, a 1–5 rating, a yes/no...)
 * so flows don't depend on customers typing exact formats.
 */
export async function generateJson<T>(opts: {
  systemInstruction: string;
  prompt: string;
}): Promise<T> {
  const ai = getClient();
  const res = await ai.models.generateContent({
    model: GENERATION_MODEL,
    contents: opts.prompt,
    config: {
      systemInstruction: opts.systemInstruction,
      temperature: 0,
      maxOutputTokens: 400,
      responseMimeType: "application/json",
    },
  });
  const text = res.text;
  if (!text || text.trim().length === 0) {
    throw new Error("Gemini returned no JSON");
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Gemini returned invalid JSON: ${text.slice(0, 200)}`);
  }
}

/** Transcribe a WhatsApp voice note (audio bytes) into plain text. */
export async function transcribeAudio(opts: {
  base64Audio: string;
  mimeType: string; // e.g. "audio/ogg"
}): Promise<string> {
  const ai = getClient();
  const res = await ai.models.generateContent({
    model: GENERATION_MODEL,
    contents: [
      {
        role: "user",
        parts: [
          {
            text: "Transcribe this voice message exactly as spoken. Output only the transcription, nothing else.",
          },
          { inlineData: { mimeType: opts.mimeType, data: opts.base64Audio } },
        ],
      },
    ],
    config: { temperature: 0, maxOutputTokens: 1000 },
  });
  const text = res.text;
  if (!text || text.trim().length === 0) {
    throw new Error("Gemini returned an empty transcription");
  }
  return text.trim();
}
