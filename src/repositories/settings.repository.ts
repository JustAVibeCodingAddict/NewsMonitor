/** Configurações não secretas (coleção `settings`). A chave de cada configuração é o nome do arquivo. */

import type { FileStore } from "../storage/file-store.js";
import { settingPath } from "../storage/layout.js";
import { SettingRecordSchema, type SettingRecord } from "../storage/records.js";

export class SettingsRepository {
  constructor(private readonly store: FileStore) {}

  get(key: string): Promise<SettingRecord | null> {
    return this.store.readRecord(settingPath(key), SettingRecordSchema);
  }

  /** Cria ou troca a configuração. O valor nunca pode ser um segredo (o formato dos dados barra). */
  set(key: string, value: unknown, description: string, now: Date = new Date()): Promise<SettingRecord> {
    return this.store.writeRecord(
      settingPath(key),
      SettingRecordSchema,
      { key, value, description, updated_at: now.toISOString() },
      "replace",
    );
  }
}
