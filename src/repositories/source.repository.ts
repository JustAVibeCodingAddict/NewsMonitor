/** Fontes de notícias (coleção `sources`). A chave de cada fonte é o domínio normalizado. */

import { randomUUID } from "node:crypto";
import { DataValidationError, describeIssues } from "../core/errors.js";
import type { FileStore } from "../storage/file-store.js";
import { normalizeDomain, sourcePath } from "../storage/layout.js";
import { SourceInputSchema, SourceRecordSchema, type SourceInput, type SourceRecord } from "../storage/records.js";

export class SourceRepository {
  constructor(private readonly store: FileStore) {}

  /** Cadastra uma fonte nova (candidata, com avaliação pendente). Recusa um domínio que já existe. */
  async create(input: SourceInput, now: Date = new Date()): Promise<SourceRecord> {
    const parsed = SourceInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new DataValidationError(`Fonte inválida: ${describeIssues(parsed.error)}`);
    }
    const stamp = now.toISOString();
    const record = { id: randomUUID(), ...parsed.data, created_at: stamp, updated_at: stamp };
    return this.store.writeRecord(sourcePath(parsed.data.domain), SourceRecordSchema, record, "create");
  }

  /**
   * Cadastra a fonte só se o domínio ainda não existe. Se já existe, devolve a
   * guardada sem mudar nada (as sementes nunca sobrescrevem alterações).
   */
  async createIfMissing(input: SourceInput, now: Date = new Date()): Promise<{ source: SourceRecord; created: boolean }> {
    const existing = await this.findByDomain(input.domain);
    if (existing !== null) {
      return { source: existing, created: false };
    }
    return { source: await this.create(input, now), created: true };
  }

  /** Procura pelo domínio, em qualquer forma de escrever (maiúsculas, ponto final...). */
  findByDomain(domain: string): Promise<SourceRecord | null> {
    const normalized = normalizeDomain(domain);
    return normalized === null ? Promise.resolve(null) : this.store.readRecord(sourcePath(normalized), SourceRecordSchema);
  }

  /** Todas as fontes guardadas. */
  async list(): Promise<SourceRecord[]> {
    const paths = await this.store.listJson("sources");
    const records = await Promise.all(paths.map((path) => this.store.readRecord(path, SourceRecordSchema)));
    return records.filter((record): record is SourceRecord => record !== null);
  }

  /** Grava uma fonte já existente (o domínio, que é a chave, não muda). */
  save(record: SourceRecord, now: Date = new Date()): Promise<SourceRecord> {
    return this.store.writeRecord(sourcePath(record.domain), SourceRecordSchema, { ...record, updated_at: now.toISOString() }, "replace");
  }
}
