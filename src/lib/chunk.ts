// Splits raw knowledge text into reasonably sized chunks for embedding.
// Strategy: split on blank lines (paragraphs / Q&A pairs), then pack
// paragraphs together until ~1500 characters. This keeps related Q&A content
// in the same chunk while staying small enough for precise retrieval.

const MAX_CHARS = 1500;

export function chunkText(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const paragraphs = normalized
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const chunks: string[] = [];
  let current = "";

  for (const para of paragraphs) {
    // A single paragraph larger than the limit gets hard-split.
    if (para.length > MAX_CHARS) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      for (let i = 0; i < para.length; i += MAX_CHARS) {
        chunks.push(para.slice(i, i + MAX_CHARS));
      }
      continue;
    }

    if (current.length + para.length + 2 > MAX_CHARS) {
      chunks.push(current);
      current = para;
    } else {
      current = current ? `${current}\n\n${para}` : para;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}
