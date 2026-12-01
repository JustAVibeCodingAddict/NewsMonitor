/**
 * Resolução de fontes (Fase 2, §9.2): de que fonte é cada documento.
 *
 * - Documento de feed já vem com a fonte (`source_hint.source_id`).
 * - Senão, pelo domínio: minúsculas, sem "www.", punycode, sem ponto final;
 *   IP, localhost e nome sem ponto são recusados.
 * - Domínio desconhecido vira fonte CANDIDATA mínima (tipo "other",
 *   avaliação pendente), com quem a descobriu em `metadata`. Nada é avaliado
 *   nem enriquecido aqui (isso é a Fase 3).
 * - No máximo `maxNew` candidatas por execução; o resto é descartado e volta
 *   pela sobreposição das janelas. Cache por execução.
 * - Em modo de ensaio (`dryRun`), nada é gravado.
 */

import { randomUUID } from "node:crypto";
import type { RawDocument } from "../normalization/schemas.js";
import type { SourceRepository } from "../repositories/source.repository.js";
import { normalizeDomain } from "../storage/layout.js";
import type { SourceRecord } from "../storage/records.js";

export type Resolution = { kind: "ok"; source: SourceRecord; created: boolean } | { kind: "invalid_source" } | { kind: "candidate_limit" };

/** Domínio como chave da fonte: sem "www." e normalizado; `null` se não serve como fonte. */
export function sourceDomain(raw: string | null): string | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase().replace(/\.$/, "");
  return normalizeDomain(lower.startsWith("www.") ? lower.slice(4) : lower);
}

export class SourceResolver {
  private readonly byDomain = new Map<string, SourceRecord | null>();
  private readonly byId = new Map<string, SourceRecord>();
  created = 0;
  dropped = 0;

  constructor(
    private readonly repo: SourceRepository,
    known: readonly SourceRecord[],
    private readonly options: { maxNew: number; runId: string; dryRun: boolean; now: () => Date },
  ) {
    for (const source of known) {
      this.byId.set(source.id, source);
      this.byDomain.set(source.domain, source);
    }
  }

  async resolve(doc: RawDocument): Promise<Resolution> {
    const hinted = doc.source_hint.source_id ? this.byId.get(doc.source_hint.source_id) : undefined;
    if (hinted) return { kind: "ok", source: hinted, created: false };

    const domain = sourceDomain(doc.source_hint.domain);
    if (domain === null) return { kind: "invalid_source" };

    if (!this.byDomain.has(domain)) this.byDomain.set(domain, await this.repo.findByDomain(domain));
    const existing = this.byDomain.get(domain);
    if (existing) return { kind: "ok", source: existing, created: false };

    if (this.created >= this.options.maxNew) {
      this.dropped += 1;
      return { kind: "candidate_limit" };
    }
    const input = {
      name: (doc.source_hint.name ?? "").trim().slice(0, 200) || domain,
      domain,
      base_url: `https://${domain}/`,
      source_type: "other" as const,
      source_status: "candidate" as const,
      assessment_status: "pending" as const,
      enabled: true,
      country: /^[A-Z]{2}$/.test(doc.source_hint.country ?? "") ? doc.source_hint.country : null,
      metadata: { discovered_by: doc.collector, query_key: doc.query_key, run_id: this.options.runId },
    };
    const now = this.options.now();
    const source = this.options.dryRun
      ? { id: randomUUID(), ...input, feed_url: null, language: null, is_primary_source: false, consecutive_failures: 0, last_checked_at: null, last_successful_fetch_at: null, created_at: now.toISOString(), updated_at: now.toISOString() }
      : (await this.repo.createIfMissing(input, now)).source;
    this.byDomain.set(domain, source);
    this.byId.set(source.id, source);
    this.created += 1;
    return { kind: "ok", source, created: true };
  }
}
