/**
 * Teste de fumaça do armazenamento (Fase 1, seção 9.2). Em cada coleção, grava um
 * registro de teste, lê de volta, confere e apaga. Os registros de teste são fáceis
 * de reconhecer (rotina "storage-smoke-test", domínio "smoke-test-*.example.com",
 * chave "smoke-test.*") e não ficam no armazenamento depois do teste.
 */

import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { DataValidationError, StorageError } from "../core/errors.js";
import { RunContext } from "../core/run-context.js";
import type { RunRepository } from "../repositories/run.repository.js";
import type { SettingsRepository } from "../repositories/settings.repository.js";
import type { SourceRepository } from "../repositories/source.repository.js";
import type { FileStore } from "../storage/file-store.js";
import { runPath, settingPath, sourcePath } from "../storage/layout.js";

export interface SmokeDeps {
  store: FileStore;
  runs: RunRepository;
  sources: SourceRepository;
  settings: SettingsRepository;
  now?: () => Date;
}

export type SmokeCollection = "runs" | "sources" | "settings";

/** Para cada coleção: `null` se o teste passou, ou o erro que fez falhar. */
export type SmokeResult = Record<SmokeCollection, unknown>;

function mustBeEqual(found: unknown, expected: unknown, what: string): void {
  if (!isDeepStrictEqual(found, expected)) {
    throw new DataValidationError(`O registro de ${what} lido de volta não é igual ao que foi gravado`);
  }
}

export async function runStorageSmokeTest(deps: SmokeDeps): Promise<SmokeResult> {
  const { store, runs, sources, settings } = deps;
  const now = deps.now ?? (() => new Date());
  const suffix = randomUUID().slice(0, 8);
  const toDelete: Array<[SmokeCollection, string]> = [];

  const tests: Record<SmokeCollection, () => Promise<void>> = {
    // Ciclo completo de uma execução: criar, começar, terminar e ler de volta.
    runs: async () => {
      const context = RunContext.create({
        workflowName: "storage-smoke-test",
        triggerType: "manual",
        externalRunId: `smoke-test:${suffix}`,
        now,
      });
      const { id, started_at: startedAt } = context.snapshot();
      toDelete.push(["runs", runPath(id, startedAt)]);
      await runs.create(context.snapshot());
      context.start();
      await runs.update(context.snapshot());
      context.finish("succeeded", { summary: { smoke_test: true } });
      await runs.update(context.snapshot());
      mustBeEqual(await runs.get(id, startedAt), context.snapshot(), "execução");
    },
    sources: async () => {
      const domain = `smoke-test-${suffix}.example.com`;
      toDelete.push(["sources", sourcePath(domain)]);
      const created = await sources.create(
        { name: "Fonte de teste (storage-smoke-test)", domain, base_url: `https://${domain}/`, source_type: "other" },
        now(),
      );
      mustBeEqual(await sources.findByDomain(domain), created, "fonte");
    },
    settings: async () => {
      const key = `smoke-test.${suffix}`;
      toDelete.push(["settings", settingPath(key)]);
      const saved = await settings.set(key, { ok: true }, "Registro de teste (storage-smoke-test)", now());
      mustBeEqual(await settings.get(key), saved, "configuração");
    },
  };

  const result: SmokeResult = { runs: null, sources: null, settings: null };
  for (const collection of Object.keys(tests) as SmokeCollection[]) {
    try {
      await tests[collection]();
    } catch (error) {
      result[collection] = error;
    }
  }

  // Apaga os registros de teste, mesmo que um teste tenha falhado no meio, e confere que sumiram.
  for (const [collection, path] of toDelete) {
    try {
      await store.delete(path);
      if (await store.exists(path)) {
        throw new StorageError(`O registro de teste "${path}" continua lá depois de apagado`);
      }
    } catch (error) {
      result[collection] ??= error;
    }
  }
  return result;
}
