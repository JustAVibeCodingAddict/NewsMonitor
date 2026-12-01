/**
 * Coleta de notícias: `npm run collect`.
 *
 * Opções:
 *   --collectors gdelt,googleNews,rss,officialSources   só estes (padrão: todos os habilitados)
 *   --dry-run            coleta e normaliza, mas não grava nada
 *   --limit N            no máximo N documentos por coletor
 *   --trigger T          manual, scheduled ou api (padrão: pelo evento do GitHub)
 *   --schedule-cron C    cron que disparou a execução, para medir o atraso (D-026)
 *
 * Códigos de saída: 0 sucesso ou parcial (com aviso), 1 falha, 2 configuração inválida.
 */

import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadDotenv } from "dotenv";
import { EXIT_CONFIG, EXIT_FAILURE, EXIT_OK, externalRunIdFromEnv, triggerTypeFromEnv } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { systemClock } from "../src/core/clock.js";
import { COLLECTOR_IDS, type CollectorId } from "../src/core/collector-ids.js";
import { ConfigError } from "../src/core/errors.js";
import { Logger } from "../src/core/logger.js";
import { TRIGGER_TYPES, type TriggerType } from "../src/core/run-state.js";
import { scheduleDelay } from "../src/core/schedule.js";
import { createSafeFetch } from "../src/http/safe-fetch.js";
import { SettingsRepository } from "../src/repositories/settings.repository.js";
import { loadCollectionConfig } from "../src/services/collection-config.js";
import { runCollection } from "../src/services/collection.service.js";
import { COLLECTION_SETTINGS } from "../src/storage/collection-settings.js";
import { FileStore } from "../src/storage/file-store.js";

export interface CliOptions {
  collectors: CollectorId[] | null;
  dryRun: boolean;
  limit: number | null;
  trigger: TriggerType | null;
  scheduleCron: string | null;
}

export function parseArgs(args: readonly string[]): CliOptions {
  const options: CliOptions = { collectors: null, dryRun: false, limit: null, trigger: null, scheduleCron: null };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    const value = () => {
      const next = args[++i];
      if (next === undefined) throw new ConfigError(`Falta o valor de ${arg}`);
      return next;
    };
    if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--collectors") {
      const list = value().split(",").map((s) => s.trim()).filter(Boolean);
      const bad = list.filter((c) => !(COLLECTOR_IDS as readonly string[]).includes(c));
      if (bad.length > 0 || list.length === 0) throw new ConfigError(`Coletor desconhecido: ${bad.join(", ") || "(vazio)"}. Use: ${COLLECTOR_IDS.join(", ")}`);
      options.collectors = [...new Set(list)] as CollectorId[];
    } else if (arg === "--limit") {
      const n = Number(value());
      if (!Number.isInteger(n) || n < 1) throw new ConfigError("--limit precisa ser um número inteiro maior que zero");
      options.limit = n;
    } else if (arg === "--trigger") {
      const t = value();
      if (!(TRIGGER_TYPES as readonly string[]).includes(t)) throw new ConfigError(`--trigger precisa ser: ${TRIGGER_TYPES.join(", ")}`);
      options.trigger = t as TriggerType;
    } else if (arg === "--schedule-cron") {
      options.scheduleCron = value();
    } else throw new ConfigError(`Opção desconhecida: ${arg}`);
  }
  return options;
}

async function main(env: NodeJS.ProcessEnv, args: readonly string[]): Promise<number> {
  const bootLog = new Logger({ level: "info", module: "collect" });
  let options: CliOptions;
  let dataDir: string;
  let logLevel;
  try {
    options = parseArgs(args);
    ({ dataDir, logLevel } = loadConfig(env));
  } catch (error) {
    bootLog.error("Configuração inválida: a coleta não iniciou", { detalhes: error instanceof Error ? error.message : String(error) });
    return EXIT_CONFIG;
  }

  const logger = new Logger({ level: logLevel, module: "collect" });
  const store = new FileStore(dataDir);
  let http: ReturnType<typeof createSafeFetch> | null = null;
  try {
    const config = loadCollectionConfig();
    const global = (await new SettingsRepository(store).get("collectors.global"))?.value;
    const parsed = COLLECTION_SETTINGS["collectors.global"].schema.safeParse(global);
    if (!parsed.success) throw new ConfigError("settings/collectors.global.json ausente ou inválido. Rode npm run storage:migrate.");
    http = createSafeFetch({
      userAgent: parsed.data.user_agent,
      timeoutMs: parsed.data.default_timeout_ms,
      maxBytes: parsed.data.max_response_bytes,
      maxRedirects: parsed.data.max_redirects,
    });
    const startedAt = new Date();
    const trigger = options.trigger ?? triggerTypeFromEnv(env);
    const outcome = await runCollection(
      { store, config, fetch: http.fetch, clock: systemClock, logger },
      {
        collectors: options.collectors,
        dryRun: options.dryRun,
        limit: options.limit,
        trigger,
        externalRunId: options.dryRun ? null : externalRunIdFromEnv(env, "collect"),
        schedule: options.scheduleCron ? scheduleDelay(options.scheduleCron, startedAt) : null,
      },
    );
    logger.info("Coleta concluída", { run_id: outcome.runId, status: outcome.status, dry_run: options.dryRun, collectors: outcome.collectors });
    if (outcome.status === "partial" && env["GITHUB_ACTIONS"] === "true") {
      console.log("::warning title=Coleta parcial::Algum coletor, feed ou consulta falhou. Veja o registro da execução.");
    }
    return outcome.status === "failed" ? EXIT_FAILURE : EXIT_OK;
  } catch (error) {
    logger.error("A coleta falhou", { error });
    return error instanceof ConfigError ? EXIT_CONFIG : EXIT_FAILURE;
  } finally {
    await http?.close();
  }
}

// Só roda quando é o comando chamado (os testes importam parseArgs sem rodar a coleta).
if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  loadDotenv({ quiet: true });
  process.exitCode = await main(process.env, process.argv.slice(2));
}
