/**
 * Migração do formato dos dados (docs/data-model.md, seção 8).
 *
 * 1 → 2 (Fase 2): grava as configurações iniciais da coleta (só as que ainda
 * não existem, então nunca desfaz uma alteração feita depois) e muda a versão
 * para 2. As coleções novas (articles, collector-runs, checkpoints) não
 * precisam de nada: as pastas aparecem quando o primeiro arquivo é gravado.
 *
 * Rodar de novo não muda nada (idempotente).
 */

import { StorageError } from "../core/errors.js";
import { COLLECTION_SETTINGS, COLLECTION_SETTING_KEYS } from "./collection-settings.js";
import type { FileStore } from "./file-store.js";
import { SCHEMA_VERSION_KEY, schemaVersionRecord } from "./initial-data.js";
import { settingPath } from "./layout.js";
import { SCHEMA_VERSION, SettingRecordSchema } from "./records.js";

/** Aplica as migrações que faltam. Devolve a lista do que foi feito (vazia se já estava na versão atual). */
export async function migrateData(store: FileStore, now: Date = new Date()): Promise<string[]> {
  const current = await store.readRecord(settingPath(SCHEMA_VERSION_KEY), SettingRecordSchema);
  if (current === null) {
    throw new StorageError("Os dados não foram inicializados: falta settings/schema_version.json (veja docs/operations.md, seção 7)");
  }
  if (current.value === SCHEMA_VERSION) {
    return [];
  }
  if (current.value !== 1) {
    throw new StorageError(`Não sei migrar a versão ${JSON.stringify(current.value)} para a ${SCHEMA_VERSION}`);
  }

  const done: string[] = [];
  for (const key of COLLECTION_SETTING_KEYS) {
    const path = settingPath(key);
    if (await store.exists(path)) continue;
    const { initial, description } = COLLECTION_SETTINGS[key];
    await store.writeRecord(path, SettingRecordSchema, { key, value: initial, description, updated_at: now.toISOString() }, "create");
    done.push(`criado: ${path}`);
  }
  await store.writeRecord(settingPath(SCHEMA_VERSION_KEY), SettingRecordSchema, schemaVersionRecord(now), "replace");
  done.push(`versão do formato: 1 → ${SCHEMA_VERSION}`);
  return done;
}
