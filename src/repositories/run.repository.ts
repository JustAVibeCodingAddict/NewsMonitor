/**
 * Execuções (coleção `runs`). Única porta de entrada para guardar e consultar
 * execuções: o resto do sistema não conhece os arquivos.
 */

import { DuplicateRecordError, InvalidTransitionError, StorageError } from "../core/errors.js";
import type { RunSnapshot } from "../core/run-context.js";
import { canTransition } from "../core/run-state.js";
import type { FileStore } from "../storage/file-store.js";
import { runPath } from "../storage/layout.js";
import { RunRecordSchema, type RunRecord } from "../storage/records.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export class RunRepository {
  constructor(private readonly store: FileStore) {}

  /**
   * Grava uma execução nova. Recusa se o mesmo id já foi gravado no dia do início
   * ou no dia anterior: é assim que a mesma execução externa nunca vira dois registros.
   */
  async create(run: RunSnapshot): Promise<RunRecord> {
    const previousDay = new Date(Date.parse(run.started_at) - DAY_MS).toISOString();
    for (const startedAt of [run.started_at, previousDay]) {
      if (await this.store.exists(runPath(run.id, startedAt))) {
        throw new DuplicateRecordError(`A execução ${run.id} já foi registrada`);
      }
    }
    return this.store.writeRecord(runPath(run.id, run.started_at), RunRecordSchema, run, "create");
  }

  /** A pasta do arquivo depende do dia do início, por isso `startedAt` é necessário. */
  get(id: string, startedAt: string): Promise<RunRecord | null> {
    return this.store.readRecord(runPath(id, startedAt), RunRecordSchema);
  }

  /** Atualiza uma execução já registrada, conferindo a mudança de estado contra o que está guardado. */
  async update(run: RunSnapshot): Promise<RunRecord> {
    const path = runPath(run.id, run.started_at);
    const current = await this.store.readRecord(path, RunRecordSchema);
    if (current === null) {
      throw new StorageError(`A execução ${run.id} ainda não foi registrada`);
    }
    if (!canTransition(current.status, run.status)) {
      throw new InvalidTransitionError(`A execução ${run.id} está "${current.status}" e não pode passar para "${run.status}"`);
    }
    return this.store.writeRecord(path, RunRecordSchema, run, "replace");
  }
}
