/**
 * Ponto de partida do sistema: liga as peças (configuração, logs, armazenamento,
 * contexto da execução e verificação de saúde) e devolve o código de saída.
 *
 * Códigos de saída:
 *   0  sucesso (ou encerramento parcial, que só gera um aviso)
 *   1  falha crítica
 *   2  configuração inválida
 */

import { loadConfig, type AppConfig } from "./config/env.js";
import { Logger } from "./core/logger.js";
import { RunContext } from "./core/run-context.js";
import type { FinalRunStatus, TriggerType } from "./core/run-state.js";
import { RunRepository } from "./repositories/run.repository.js";
import { SettingsRepository } from "./repositories/settings.repository.js";
import { SourceRepository } from "./repositories/source.repository.js";
import { FileStore } from "./storage/file-store.js";
import { buildChecks, runChecks, type HealthReport } from "./services/health.service.js";

export const EXIT_OK = 0;
export const EXIT_FAILURE = 1;
export const EXIT_CONFIG = 2;

/** O gatilho do GitHub vira o tipo de disparo guardado na execução. Fora do GitHub, é manual. */
export function triggerTypeFromEnv(env: NodeJS.ProcessEnv): TriggerType {
  switch (env["GITHUB_EVENT_NAME"]) {
    case "schedule":
      return "scheduled";
    case "repository_dispatch":
      return "api";
    default:
      return "manual";
  }
}

/**
 * Identificador da execução do GitHub (execução + tentativa + rotina). A rotina entra
 * porque todos os jobs de uma execução do GitHub têm o mesmo número. Fora do GitHub, não há.
 */
export function externalRunIdFromEnv(env: NodeJS.ProcessEnv, workflowName: string): string | null {
  const runId = env["GITHUB_RUN_ID"];
  const attempt = env["GITHUB_RUN_ATTEMPT"];
  const valid = runId !== undefined && attempt !== undefined && /^\d{1,20}$/.test(runId) && /^\d{1,5}$/.test(attempt);
  return valid ? `github-actions:${runId}:${attempt}:${workflowName}` : null;
}

const FINAL_STATUS: Record<HealthReport["status"], FinalRunStatus> = {
  healthy: "succeeded",
  degraded: "partial",
  unhealthy: "failed",
};

/** Roda uma rotina completa: registra a execução, verifica a saúde, registra o resultado e devolve o código de saída. */
export async function runRoutine(workflowName: string, env: NodeJS.ProcessEnv = process.env): Promise<number> {
  let config: AppConfig;
  try {
    config = loadConfig(env);
  } catch (error) {
    new Logger({ level: "info", module: "app" }).error("Configuração inválida: a aplicação não iniciou", {
      detalhes: error instanceof Error ? error.message : String(error),
    });
    return EXIT_CONFIG;
  }

  const store = new FileStore(config.dataDir);
  const runs = new RunRepository(store);
  const context = RunContext.create({
    workflowName,
    triggerType: triggerTypeFromEnv(env),
    externalRunId: externalRunIdFromEnv(env, workflowName),
  });
  const log = new Logger({ level: config.logLevel, module: "app", runId: context.id });
  log.info("Aplicação iniciada", {
    node_version: process.version,
    node_env: config.nodeEnv,
    workflow: workflowName,
    trigger: context.triggerType,
  });

  try {
    await runs.create(context.snapshot());
    context.start();
    await runs.update(context.snapshot());

    const report = await runChecks(
      buildChecks({ store, runs, sources: new SourceRepository(store), settings: new SettingsRepository(store) }),
    );

    const statuses = Object.values(report.checks);
    context.addMetric("checks_total", statuses.length);
    context.addMetric("checks_ok", statuses.filter((status) => status === "ok").length);
    context.addMetric("checks_warning", statuses.filter((status) => status === "warning").length);
    context.addMetric("checks_failed", statuses.filter((status) => status === "failed").length);
    for (const [name, problem] of Object.entries(report.problems)) {
      context.recordError(`${name}: ${problem}`);
    }
    context.finish(FINAL_STATUS[report.status], { summary: { health: report, node_version: process.version } });
    await runs.update(context.snapshot());

    const fields = { status: report.status, checks: report.checks, problems: report.problems };
    if (report.status === "healthy") {
      log.info("Verificação de saúde concluída", fields);
    } else if (report.status === "degraded") {
      log.warn("Verificação de saúde concluída com avisos", fields);
    } else {
      log.error("Verificação de saúde encontrou falhas", fields);
    }
    return report.status === "unhealthy" ? EXIT_FAILURE : EXIT_OK;
  } catch (error) {
    log.error("A execução falhou", { error });
    try {
      context.recordError(error);
      context.finish("failed");
      await runs.update(context.snapshot());
    } catch (secondary) {
      log.error("Não foi possível registrar a falha da execução", { error: secondary });
    }
    return EXIT_FAILURE;
  }
}
