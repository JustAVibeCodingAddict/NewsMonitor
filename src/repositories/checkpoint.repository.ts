/** Checkpoints da coleta (coleção `checkpoints`): onde cada coletor parou em cada escopo. */

import type { CollectorId } from "../core/collector-ids.js";
import type { FileStore } from "../storage/file-store.js";
import { checkpointPath } from "../storage/layout.js";
import { CheckpointRecordSchema, type CheckpointRecord } from "../storage/records.js";

export class CheckpointRepository {
  constructor(private readonly store: FileStore) {}

  async get(collector: CollectorId, scopeKey: string): Promise<CheckpointRecord | null> {
    return this.store.readRecord(checkpointPath(collector, scopeKey), CheckpointRecordSchema);
  }

  /** Todos os checkpoints de um coletor. */
  async list(collector: CollectorId): Promise<CheckpointRecord[]> {
    const paths = await this.store.listJson(`checkpoints/${collector}`);
    const records = await Promise.all(paths.map((path) => this.store.readRecord(path, CheckpointRecordSchema)));
    return records.filter((record): record is CheckpointRecord => record !== null);
  }

  async save(record: CheckpointRecord): Promise<CheckpointRecord> {
    return this.store.writeRecord(checkpointPath(record.collector, record.scope_key), CheckpointRecordSchema, record, "replace");
  }
}
