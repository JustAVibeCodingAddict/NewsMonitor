/**
 * Normalização (Fase 2, §8): função pura, com relógio injetável. Transforma um
 * RawDocument no artigo que será gravado, ou diz por que ele foi descartado.
 */

import type { RawDocument } from "./schemas.js";
import { parseDate } from "./date.js";
import { contentHash, urlHash } from "./hash.js";
import { detectLanguage } from "./language.js";
import { cutAtWord, normalizeForMatch, plainText } from "./text.js";
import { canonicalizeUrl, resolveUrl, type TrackingParams } from "./url.js";

export interface NormalizeContext {
  now: number;
  trackingParams: TrackingParams;
  maxItemAgeDays: number;
  maxFutureSkewHours: number;
}

export const INVALID_REASONS = ["invalid_url", "missing_title", "invalid_document"] as const;
export type InvalidReason = (typeof INVALID_REASONS)[number];

/** Artigo pronto, faltando só `source_id` e `first_run_id` (o serviço resolve a fonte). */
export interface NormalizedDocument {
  title: string;
  title_normalized: string;
  canonical_url: string;
  original_url: string;
  url_hash: string;
  url_kind: "direct" | "redirect_unresolved";
  published_at: string | null;
  published_at_basis: "source" | "source_date_only" | "collector_seen" | "unknown";
  updated_at_source: string | null;
  language: string | null;
  language_basis: "metadata" | "heuristic" | "unknown";
  publisher_country: string | null;
  excerpt: string | null;
  content_hash: string;
  first_collector: RawDocument["collector"];
  first_query_key: string | null;
}

export type NormalizeResult =
  | { kind: "ok"; article: NormalizedDocument; futureDate: boolean }
  | { kind: "out_of_window" }
  | { kind: "invalid"; reason: InvalidReason };

const HOUR = 3_600_000;

export function normalizeDocument(raw: RawDocument, ctx: NormalizeContext): NormalizeResult {
  const title = cutAtWord(plainText(raw.title), 500);
  if (title === "") return { kind: "invalid", reason: "missing_title" };

  const base = raw.base_url ?? undefined;
  const original = resolveUrl(raw.url, base);
  const fromFeed = raw.canonical_url ? canonicalizeUrl(raw.canonical_url, ctx.trackingParams, base) : null;
  const canonical = fromFeed ?? (original ? canonicalizeUrl(original, ctx.trackingParams) : null);
  if (original === null || canonical === null) return { kind: "invalid", reason: "invalid_url" };

  let published_at: string | null = null;
  let published_at_basis: NormalizedDocument["published_at_basis"] = "unknown";
  let futureDate = false;
  const parsed = parseDate(raw.raw_date);
  if (parsed) {
    const time = parsed.date.getTime();
    if (time > ctx.now + ctx.maxFutureSkewHours * HOUR) {
      futureDate = true;
    } else {
      if (time < ctx.now - ctx.maxItemAgeDays * 24 * HOUR) return { kind: "out_of_window" };
      published_at = parsed.date.toISOString();
      published_at_basis = raw.date_kind === "collector_seen" ? "collector_seen" : parsed.dateOnly ? "source_date_only" : "source";
    }
  }
  const updated = parseDate(raw.raw_updated_date);
  const updated_at_source = updated && updated.date.getTime() <= ctx.now + ctx.maxFutureSkewHours * HOUR ? updated.date.toISOString() : null;

  const excerptText = raw.excerpt === null ? "" : cutAtWord(plainText(raw.excerpt), 500);
  const excerpt = excerptText === "" ? null : excerptText;
  const title_normalized = normalizeForMatch(title) || title.toLowerCase();
  const language = detectLanguage(raw.language, `${title} ${excerpt ?? ""}`);

  return {
    kind: "ok",
    futureDate,
    article: {
      title,
      title_normalized,
      canonical_url: canonical,
      original_url: original,
      url_hash: urlHash(canonical),
      url_kind: raw.url_kind,
      published_at,
      published_at_basis,
      updated_at_source,
      language: language.language,
      language_basis: language.basis,
      publisher_country: /^[A-Z]{2}$/.test(raw.source_hint.country ?? "") ? raw.source_hint.country : null,
      excerpt,
      content_hash: contentHash(title_normalized, excerpt === null ? null : normalizeForMatch(excerpt)),
      first_collector: raw.collector,
      first_query_key: raw.query_key,
    },
  };
}
