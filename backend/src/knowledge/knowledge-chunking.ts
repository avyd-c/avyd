import { createHash } from 'crypto';

/**
 * Markdown chunking for the product knowledge base (سند §۲).
 *
 * The corpus is the owner's help material — public product documentation, never
 * a tenant's business data, chat or complaint text (§۲/§۷). Chunks split on
 * headings so a citation can name «title + heading», and every chunk keeps the
 * normalized text its keyword ranking runs over.
 */

/** One ingestible document, read from a markdown file by the CLI. */
export interface KnowledgeSourceDocument {
  /** Repo-relative path the citation prints, e.g. `docs/03-backend/menu-and-content.md`. */
  sourcePath: string;
  content: string;
  lang?: string;
  sourceType?: string;
}

/** One chunk after splitting, before the repository writes it. */
export interface KnowledgeChunkDraft {
  ord: number;
  heading: string;
  content: string;
  contentNorm: string;
  lang: string;
}

/** Chunks longer than this are cut at paragraph boundaries (soft cap). */
export const KNOWLEDGE_CHUNK_MAX_CHARS = 1_200;

/** sha256 of the raw document — the ingest idempotency key. */
export function knowledgeContentHash(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

/**
 * One normalization for indexing and querying alike (سند §۵: Persian/Arabic
 * spelling variants must meet): Arabic ي/ك/ة/ؤ/ئ fold to Persian, the ZWNJ
 * becomes a space so «می‌شود» and «می شود» tokenize alike, Latin lowercases,
 * and whitespace collapses. Digits are kept as written — a query about «۳۰»
 * matches a document printing ۳۰ after {@link normalizeDigitsFa} folds both.
 */
export function normalizeKnowledgeText(text: string): string {
  let out = '';
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 0x064a || code === 0x06cc)
      out += 'ی'; // ي -> ی
    else if (code === 0x0643 || code === 0x06a9)
      out += 'ک'; // ك -> ک
    else if (code === 0x0629)
      out += 'ه'; // ة -> ه
    else if (code === 0x0624)
      out += 'و'; // ؤ -> و
    else if (code === 0x0626)
      out += 'ی'; // ئ -> ی
    else if (code === 0x200c || code === 0x200d)
      out += ' '; // ZWNJ/ZWJ
    else if (code >= 0x06f0 && code <= 0x06f9) out += String(code - 0x06f0);
    else if (code >= 0x0660 && code <= 0x0669) out += String(code - 0x0660);
    else out += char;
  }
  return out.toLowerCase().replace(/\s+/g, ' ').trim();
}

/** The word tokens of a normalized text, length ≥ 2 (Persian roots are short). */
export function knowledgeTokens(text: string): string[] {
  const normalized = normalizeKnowledgeText(text);
  return normalized.match(/[\p{L}\p{N}]+/gu) ?? [];
}

/**
 * Persian function words that must never vote for a capability or a chunk.
 *
 * Without this list, a general question («مدیریت کارکنان به چه صورت است در
 * این سیستم؟») ties on «در»/«است» — words nearly every catalog prerequisite
 * contains — and the first row in catalog order (orders-pos) wins by
 * accident. The list is the contract set plus the fragments normalization
 * itself produces: ZWNJ becomes a space, so «می‌شود» tokenizes as می + شود
 * and «نمی‌شود» as نمی + شود; the joined spellings (میشود) and common forms
 * of بودن/شدن (باشد، هست، شوند) are listed for the same reason. One shared
 * set, reused by catalog scoring and chunk keyword scoring alike, so a
 * stopword-only query scores zero everywhere.
 */
export const KNOWLEDGE_STOPWORDS: ReadonlySet<string> = new Set([
  'در',
  'به',
  'از',
  'با',
  'تا',
  'برای',
  'است',
  'بود',
  'شود',
  'چه',
  'چرا',
  'چگونه',
  'چطور',
  'کجا',
  'این',
  'آن',
  'را',
  'که',
  'می',
  // ZWNJ-split fragments and joined forms of the same light verbs.
  'نمی',
  'میشود',
  'نمیشود',
  'میشد',
  'شده',
  'شوند',
  'باشد',
  'باشند',
  'هست',
  'هستند',
]);

/**
 * The tokens of a text that may actually distinguish one capability (or
 * chunk) from another: length ≥ 2 and not a {@link KNOWLEDGE_STOPWORDS}
 * function word. A stopword-only or empty text yields `[]`.
 */
export function distinctiveKnowledgeTokens(text: string): string[] {
  return knowledgeTokens(text).filter(
    (token) => token.length >= 2 && !KNOWLEDGE_STOPWORDS.has(token),
  );
}

/** Split one document into heading sections, then paragraphs under the cap. */
export function chunkKnowledgeDocument(
  doc: KnowledgeSourceDocument,
): KnowledgeChunkDraft[] {
  const lang = doc.lang?.trim() || 'fa';
  const sections: { heading: string; body: string }[] = [];
  let heading = '';
  let lines: string[] = [];
  const flush = () => {
    const body = lines.join('\n').trim();
    if (body) sections.push({ heading, body });
    lines = [];
  };
  for (const line of doc.content.split(/\r?\n/)) {
    const match = line.match(/^(#{1,6})\s+(.+)$/);
    if (match) {
      flush();
      heading = match[2].trim();
    } else {
      lines.push(line);
    }
  }
  flush();

  const drafts: KnowledgeChunkDraft[] = [];
  let ord = 0;
  for (const section of sections) {
    const paragraphs = section.body
      .split(/\n{2,}/)
      .map((part) => part.trim())
      .filter(Boolean);
    let current = '';
    const push = (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      drafts.push({
        ord: ord++,
        heading: section.heading,
        content: trimmed,
        contentNorm: normalizeKnowledgeText(`${section.heading} ${trimmed}`),
        lang,
      });
    };
    for (const paragraph of paragraphs) {
      if (
        current &&
        current.length + paragraph.length + 2 > KNOWLEDGE_CHUNK_MAX_CHARS
      ) {
        push(current);
        current = '';
      }
      if (paragraph.length > KNOWLEDGE_CHUNK_MAX_CHARS) {
        if (current) push(current);
        current = '';
        for (
          let at = 0;
          at < paragraph.length;
          at += KNOWLEDGE_CHUNK_MAX_CHARS
        ) {
          push(paragraph.slice(at, at + KNOWLEDGE_CHUNK_MAX_CHARS));
        }
        continue;
      }
      current = current ? `${current}\n\n${paragraph}` : paragraph;
    }
    if (current) push(current);
  }
  return drafts;
}
