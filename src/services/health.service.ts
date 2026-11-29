/**
 * Verificação de saúde (Fase 1, seção 9.1). Cada verificação é essencial ou
 * opcional: se uma essencial falha, o sistema está "unhealthy"; se só uma
 * opcional falha, está "degraded" (a execução termina como "partial").
 *
 *   {"status":"healthy","checks":{"configuration":"ok","storage":"ok","runs":"ok",
 *    "sources":"ok","settings":"ok","schema_version":"ok"},"problems":{}}
 *
 * Hoje todas as verificações são essenciais. O suporte a opcionais existe porque a
 * especificação pede encerramento parcial (seção 7.3) e fica testado.
 */

import { StorageError, describeError } from "../core/errors.js";
import { SCHEMA_VERSION_KEY } from "../storage/initial-data.js";
import { SCHEMA_VERSION } from "../storage/records.js";
import type { SettingsRepository } from "../repositories/settings.repository.js";
import { runStorageSmokeTest, type SmokeCollection, type SmokeDeps, type SmokeResult } from "./storage-smoke.service.js";

export type CheckStatus = "ok" | "warning" | "failed";

export interface Check {
  name: string;
  essential: boolean;
  /** Termina normalmente se está tudo certo, ou lança um erro. */
  run: () => Promise<void>;
}

export interface HealthReport {
  status: "healthy" | "degraded" | "unhealthy";
  checks: Record<string, CheckStatus>;
  /** Para cada verificação que não passou, o motivo (texto seguro). */
  problems: Record<string, string>;
}

/** Roda todas as verificações (mesmo depois de uma falha) e monta o relatório. */
export async function runChecks(checks: readonly Check[]): Promise<HealthReport> {
  const report: HealthReport = { status: "healthy", checks: {}, problems: {} };
  for (const check of checks) {
    try {
      await check.run();
      report.checks[check.name] = "ok";
    } catch (error) {
      report.checks[check.name] = check.essential ? "failed" : "warning";
      report.problems[check.name] = describeError(error);
    }
  }
  const statuses = Object.values(report.checks);
  report.status = statuses.includes("failed") ? "unhealthy" : statuses.includes("warning") ? "degraded" : "healthy";
  return report;
}

async function checkSchemaVersion(settings: SettingsRepository): Promise<void> {
  const record = await settings.get(SCHEMA_VERSION_KEY);
  if (record === null) {
    throw new StorageError(
      "Os dados não foram inicializados: falta settings/schema_version.json (rode npm run storage:init, veja docs/operations.md, seção 7)",
    );
  }
  if (record.value !== SCHEMA_VERSION) {
    throw new StorageError(
      `A versão do formato dos dados (${JSON.stringify(record.value)}) é diferente da versão do código (${SCHEMA_VERSION}); veja docs/data-model.md, seção 8`,
    );
  }
}

/** As verificações da Fase 1. O teste de fumaça roda uma vez só e responde por `runs`, `sources` e `settings`. */
export function buildChecks(deps: SmokeDeps): Check[] {
  let smoke: Promise<SmokeResult> | undefined;
  const smokeResult = (): Promise<SmokeResult> => (smoke ??= deps.store.ensureRoot().then(() => runStorageSmokeTest(deps)));
  const fromSmoke = (name: SmokeCollection): Check => ({
    name,
    essential: true,
    run: async () => {
      const problem = (await smokeResult())[name];
      if (problem !== null) {
        throw problem;
      }
    },
  });

  return [
    // A configuração já foi validada na partida: se o código chegou até aqui, ela está certa.
    { name: "configuration", essential: true, run: () => Promise.resolve() },
    { name: "storage", essential: true, run: () => deps.store.ensureRoot() },
    fromSmoke("runs"),
    fromSmoke("sources"),
    fromSmoke("settings"),
    { name: "schema_version", essential: true, run: () => checkSchemaVersion(deps.settings) },
  ];
}
