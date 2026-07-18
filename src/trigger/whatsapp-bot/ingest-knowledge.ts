import { schemaTask, logger } from "@trigger.dev/sdk";
import { z } from "zod";
import { extractText, getDocumentProxy } from "unpdf";
import { getSupabaseAdmin } from "../../lib/supabase.js";
import { embedMany, EMBEDDING_DIM } from "../../lib/gemini.js";
import { chunkText } from "../../lib/chunk.js";

/**
 * Ingests a business's FAQ / product knowledge into the vector store.
 *
 * Run this when onboarding a business or whenever their info changes.
 * Provide EITHER `text` (pasted FAQ / catalogue text) OR `pdfUrl` (a link to
 * a PDF to fetch and parse) — or both.
 */
export const ingestKnowledge = schemaTask({
  id: "ingest-knowledge",
  maxDuration: 300,
  schema: z
    .object({
      // Which business this knowledge belongs to (businesses.id).
      businessId: z.string().uuid(),
      // A label for where this came from, e.g. "faq" or "returns-policy.pdf".
      source: z.string().min(1).default("faq"),
      // Pasted FAQ / product text.
      text: z.string().optional(),
      // Optional public URL to a PDF to fetch and parse.
      pdfUrl: z.string().url().optional(),
      // If true, delete existing chunks for this (business, source) first,
      // so re-ingesting replaces rather than duplicates.
      replace: z.boolean().default(true),
    })
    .refine((v) => v.text || v.pdfUrl, {
      message: "Provide either `text` or `pdfUrl`.",
    }),
  run: async (payload) => {
    const supabase = getSupabaseAdmin();

    // 1. Confirm the business exists (fail fast with a clear message).
    const { data: business, error: bizErr } = await supabase
      .from("businesses")
      .select("id, name")
      .eq("id", payload.businessId)
      .maybeSingle();
    if (bizErr) throw new Error(`Business lookup failed: ${bizErr.message}`);
    if (!business) {
      throw new Error(
        `No business found with id ${payload.businessId}. Insert it into the "businesses" table first.`
      );
    }

    // 2. Gather raw text from the pasted text and/or the PDF.
    const sources: string[] = [];
    if (payload.text) sources.push(payload.text);

    if (payload.pdfUrl) {
      logger.info("Fetching PDF", { pdfUrl: payload.pdfUrl });
      const resp = await fetch(payload.pdfUrl);
      if (!resp.ok) {
        throw new Error(`Failed to fetch PDF (${resp.status})`);
      }
      const buffer = new Uint8Array(await resp.arrayBuffer());
      const pdf = await getDocumentProxy(buffer);
      const { text: pdfText } = await extractText(pdf, { mergePages: true });
      sources.push(Array.isArray(pdfText) ? pdfText.join("\n\n") : pdfText);
    }

    // 3. Chunk it.
    const chunks = sources.flatMap((s) => chunkText(s));
    if (chunks.length === 0) {
      throw new Error("No text content found to ingest.");
    }
    logger.info("Chunked knowledge", {
      businessName: business.name,
      chunks: chunks.length,
    });

    // 4. Embed all chunks.
    const embeddings = await embedMany(chunks);
    if (embeddings.some((e) => e.length !== EMBEDDING_DIM)) {
      throw new Error(
        `Embedding dimension mismatch — expected ${EMBEDDING_DIM}.`
      );
    }

    // 5. Optionally clear old chunks for this (business, source), then insert.
    if (payload.replace) {
      const { error: delErr } = await supabase
        .from("knowledge_chunks")
        .delete()
        .eq("business_id", payload.businessId)
        .eq("source", payload.source);
      if (delErr) throw new Error(`Failed to clear old chunks: ${delErr.message}`);
    }

    const rows = chunks.map((content, i) => ({
      business_id: payload.businessId,
      content,
      source: payload.source,
      embedding: embeddings[i],
    }));

    const { error: insErr } = await supabase.from("knowledge_chunks").insert(rows);
    if (insErr) throw new Error(`Failed to insert chunks: ${insErr.message}`);

    logger.info("Ingest complete", {
      businessName: business.name,
      inserted: rows.length,
    });

    return { businessId: payload.businessId, chunksInserted: rows.length };
  },
});
