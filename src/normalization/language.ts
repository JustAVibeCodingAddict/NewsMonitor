/**
 * Idioma (Fase 2, §8.4): primeiro o metadado do coletor ou do feed; depois uma
 * heurística de palavras funcionais (só português e inglês); senão "unknown".
 * Nunca se deduz o idioma pelo país do veículo.
 */

export interface LanguageGuess {
  language: string | null;
  basis: "metadata" | "heuristic" | "unknown";
}

const NAMES: Readonly<Record<string, string>> = {
  portuguese: "pt", "português": "pt", portugues: "pt", english: "en", "inglês": "en", ingles: "en",
  spanish: "es", "espanhol": "es", french: "fr", "francês": "fr", german: "de", "alemão": "de", italian: "it",
  russian: "ru", chinese: "zh", arabic: "ar", japanese: "ja", korean: "ko", dutch: "nl", turkish: "tr",
  hindi: "hi", ukrainian: "uk", polish: "pl", hebrew: "he", persian: "fa", indonesian: "id",
};

/** Código ISO 639-1 a partir de "pt", "pt-BR", "en_US", "Portuguese"... ou `null`. */
export function languageFromMetadata(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim().toLowerCase();
  const code = /^([a-z]{2})(?:[-_][a-z0-9]{2,8})*$/.exec(text);
  if (code) return code[1]!;
  return NAMES[text] ?? null;
}

const PT = new Set(["de", "da", "do", "das", "dos", "que", "não", "nao", "uma", "para", "com", "por", "como", "mais", "foi", "são", "sao", "pelo", "pela", "nos", "nas", "ao", "aos", "à", "às", "seu", "sua", "também", "após", "entre", "sobre", "diz", "em", "no", "na", "os", "as", "um", "é"]);
const EN = new Set(["the", "of", "and", "to", "in", "is", "for", "on", "with", "that", "this", "was", "are", "from", "by", "at", "after", "over", "says", "will", "has", "have", "its", "an", "as", "be", "it", "who", "new", "into"]);

/** Precisa de pelo menos 2 palavras funcionais e uma margem de 2 sobre o outro idioma. */
export function guessLanguage(text: string): LanguageGuess {
  const words = text.toLowerCase().match(/[\p{L}]+/gu) ?? [];
  if (words.length < 4) return { language: null, basis: "unknown" };
  let pt = 0;
  let en = 0;
  for (const word of words) {
    if (PT.has(word)) pt += 1;
    if (EN.has(word)) en += 1;
  }
  if (pt >= 2 && pt - en >= 2) return { language: "pt", basis: "heuristic" };
  if (en >= 2 && en - pt >= 2) return { language: "en", basis: "heuristic" };
  return { language: null, basis: "unknown" };
}

export function detectLanguage(metadata: string | null | undefined, text: string): LanguageGuess {
  const fromMeta = languageFromMetadata(metadata);
  return fromMeta ? { language: fromMeta, basis: "metadata" } : guessLanguage(text);
}
