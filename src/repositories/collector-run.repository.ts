/** Resultado de cada coletor em cada execução (coleção `collector-runs`). Um registro nunca é reescrito. */

import type { FileStore } from "../storage/file-store.js";
import { collectorRunPath } from "../storage/layout.js";
import { CollectorRunRecordSchema, type CollectorRunRecord } from "../storage/records.js";

export class CollectorRunRepository {
  constructor(private readonly store: FileStore) {}

  create(record: CollectorRunRecord): Promise<CollectorRunRecord> {
    return this.store.writeRecord(collectorRunPath(record.id, record.started_at), CollectorRunRecordSchema, record, "create");
  }

  /** Registros de um dia (data UTC no formato AAAA-MM-DD). */
  async listByDay(day: string): Promise<CollectorRunRecord[]> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new RangeError(`Dia inválido: ${day}`);
    const paths = await this.store.listJson(`collector-runs/${day.replaceAll("-", "/")}`);
    const records = await Promise.all(paths.map((path) => this.store.readRecord(path, CollectorRunRecordSchema)));
    return records.filter((record): record is CollectorRunRecord => record !== null);
  }
}
