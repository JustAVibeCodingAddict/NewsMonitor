/**
 * Logs estruturados: uma linha JSON por mensagem.
 *
 *   {"timestamp":"2026-11-28T06:17:03.000Z","level":"info","module":"app","message":"...","run_id":"..."}
 *
 * Nunca registra credenciais: campos com nome de credencial e textos com
 * formato de credencial são trocados por "[REDACTED]" antes de escrever.
 * Erros (`Error`) são escritos por extenso, também sem segredos.
 */

import { REDACTED, isSecretLikeKey, redactSecrets } from "./secrets.js";

export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Recebe a linha pronta. Em `warn` e `error` o padrão escreve na saída de erro. */
export type LogWriter = (level: LogLevel, line: string) => void;

const writeToConsole: LogWriter = (level, line) => {
  (level === "warn" || level === "error" ? process.stderr : process.stdout).write(`${line}\n`);
};

/** Limpeza aplicada a cada valor pelo JSON.stringify. */
function clean(key: string, value: unknown): unknown {
  if (isSecretLikeKey(key) && (typeof value === "string" ? value !== "" : typeof value === "object" && value !== null)) {
    return REDACTED;
  }
  if (typeof value === "string") {
    return redactSecrets(value);
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (value instanceof Error) {
    return { name: value.name, code: (value as { code?: unknown }).code, message: value.message, stack: value.stack, cause: value.cause };
  }
  return value;
}

export interface LoggerOptions {
  level: LogLevel;
  module: string;
  /** Identificador da execução, escrito em toda linha. */
  runId?: string;
  write?: LogWriter;
  now?: () => Date;
}

export class Logger {
  constructor(private readonly options: LoggerOptions) {}

  /** Novo logger com outro módulo (e, se quiser, outra execução), com o mesmo nível e destino. */
  child(module: string, runId: string | undefined = this.options.runId): Logger {
    return new Logger({ ...this.options, module, runId });
  }

  debug(message: string, fields?: Record<string, unknown>): void {
    this.log("debug", message, fields);
  }

  info(message: string, fields?: Record<string, unknown>): void {
    this.log("info", message, fields);
  }

  warn(message: string, fields?: Record<string, unknown>): void {
    this.log("warn", message, fields);
  }

  error(message: string, fields?: Record<string, unknown>): void {
    this.log("error", message, fields);
  }

  private log(level: LogLevel, message: string, fields: Record<string, unknown> = {}): void {
    const { level: minimum, module, runId, write = writeToConsole, now = () => new Date() } = this.options;
    if (LOG_LEVELS.indexOf(level) < LOG_LEVELS.indexOf(minimum)) {
      return;
    }

    // Os campos principais vêm primeiro e não podem ser trocados pelos campos extras.
    const entry: Record<string, unknown> = { timestamp: now().toISOString(), level, module, message };
    if (runId !== undefined) {
      entry["run_id"] = runId;
    }
    for (const [key, value] of Object.entries(fields)) {
      if (!(key in entry)) {
        entry[key] = value;
      }
    }

    let line: string;
    try {
      line = JSON.stringify(entry, clean);
    } catch {
      // Campos que o JSON não consegue escrever (por exemplo, referência circular).
      line = JSON.stringify({ timestamp: entry["timestamp"], level, module, message, aviso: "os campos extras não puderam ser escritos" }, clean);
    }
    write(level, line);
  }
}
