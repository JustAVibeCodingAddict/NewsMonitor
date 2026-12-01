/**
 * Artigos (coleção `articles`). Faz o papel da função `ingest_articles` da
 * especificação (Fase 2, §5.5), adaptada para arquivos (docs/decisions.md, D-028):
 *
 * - a chave é o url_hash: a mesma URL nunca vira dois artigos;
 * - artigo já visto: `last_seen_at` e `seen_count` mudam no máximo uma vez por
 *   dia (UTC), para não reescrever milhares de arquivos a cada execução;
 * - campos vazios são preenchidos; `published_at` só é trocado por uma base
 *   mais forte (`collector_seen` nunca substitui `source`);
 * - se o conteúdo mudou e a base da data é confiável, título e trecho são
 *   atualizados, `revision_count` aumenta e `content_changed_at` é marcado.
 *
 * A gravação do lote só vira definitiva no commit da branch `data`, feito pelo
 * workflow depois que a execução termina (é isso que torna o lote atômico).
 */

import { randomUUID } from "node:crypto";
import type { FileStore } from "../storage/file-store.js";
import { articlePath } from "../storage/layout.js";
import { ArticleRecordSchema, PUBLISHED_AT_BASES, type ArticleRecord, type NewArticle } from "../storage/records.js";

export interface IngestCounts {
  inserted: number;
  updated: number;
  changed: number;
  unchanged: number;
}

/** Quanto menor o índice, mais forte a base (source > source_date_only > collector_seen > unknown). */
const strength = (basis: ArticleRecord["published_at_basis"]) => PUBLISHED_AT_BASES.length - PUBLISHED_AT_BASES.indexOf(basis);
const RELIABLE_BASES = new Set(["source", "source_date_only"]);
const FILLABLE = ["updated_at_source", "language", "publisher_country", "excerpt", "first_query_key"] as const;

export class ArticleRepository {
  constructor(private readonly store: FileStore) {}

  get(urlHash: string): Promise<ArticleRecord | null> {
    return this.store.readRecord(articlePath(urlHash), ArticleRecordSchema);
  }

  /** Grava um lote. Artigos repetidos dentro do próprio lote contam uma vez só. */
  async ingest(articles: readonly NewArticle[], now: Date = new Date()): Promise<IngestCounts> {
    const counts: IngestCounts = { inserted: 0, updated: 0, changed: 0, unchanged: 0 };
    const stamp = now.toISOString();
    for (const article of articles) {
      const path = articlePath(article.url_hash);
      const current = await this.store.readRecord(path, ArticleRecordSchema);
      if (current === null) {
        const record = {
          id: randomUUID(),
          ...article,
          first_seen_at: stamp,
          last_seen_at: stamp,
          seen_count: 1,
          revision_count: 0,
          content_changed_at: null,
          created_at: stamp,
          updated_at: stamp,
        };
        await this.store.writeRecord(path, ArticleRecordSchema, record, "create");
        counts.inserted += 1;
        continue;
      }

      const { record: next, contentChanged } = merge(current, article, stamp);
      if (next === current) {
        counts.unchanged += 1;
        continue;
      }
      await this.store.writeRecord(path, ArticleRecordSchema, next, "replace");
      counts.updated += 1;
      if (contentChanged) counts.changed += 1;
    }
    return counts;
  }
}

/** Junta o que chegou com o que está guardado. Devolve o mesmo objeto se nada mudou. */
export function merge(current: ArticleRecord, incoming: NewArticle, stamp: string): { record: ArticleRecord; contentChanged: boolean } {
  const next: ArticleRecord = { ...current };
  let changed = false;
  let contentChanged = false;

  if (current.last_seen_at.slice(0, 10) < stamp.slice(0, 10)) {
    next.last_seen_at = stamp;
    next.seen_count = current.seen_count + 1;
    changed = true;
  }
  for (const field of FILLABLE) {
    if (current[field] === null && incoming[field] !== null) {
      (next as Record<string, unknown>)[field] = incoming[field];
      changed = true;
    }
  }
  if (incoming.language !== null && current.language_basis === "unknown" && incoming.language_basis !== "unknown") {
    next.language = incoming.language;
    next.language_basis = incoming.language_basis;
    changed = true;
  }
  if (incoming.published_at !== null && (current.published_at === null || strength(incoming.published_at_basis) > strength(current.published_at_basis))) {
    next.published_at = incoming.published_at;
    next.published_at_basis = incoming.published_at_basis;
    changed = true;
  }
  if (incoming.content_hash !== current.content_hash && RELIABLE_BASES.has(incoming.published_at_basis)) {
    next.title = incoming.title;
    next.title_normalized = incoming.title_normalized;
    next.excerpt = incoming.excerpt ?? current.excerpt;
    next.content_hash = incoming.content_hash;
    next.revision_count = current.revision_count + 1;
    next.content_changed_at = stamp;
    changed = true;
    contentChanged = true;
  }
  if (!changed) return { record: current, contentChanged: false };
  next.updated_at = stamp;
  return { record: next, contentChanged };
}
