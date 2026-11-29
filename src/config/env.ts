/**
 * Leitura e validação das variáveis de ambiente. A aplicação para na
 * inicialização se alguma estiver ausente ou inválida. As mensagens dizem o
 * nome da variável e o motivo, e nunca repetem o valor recebido.
 */

import { z } from "zod";
import { ConfigError } from "../core/errors.js";
import { LOG_LEVELS, type LogLevel } from "../core/logger.js";

/** Variável vazia (como no .env.example) vale o mesmo que variável ausente. */
const blankIsMissing = (value: unknown): unknown => (typeof value === "string" && value.trim() === "" ? undefined : value);

const EnvSchema = z.object({
  NODE_ENV: z.preprocess(
    blankIsMissing,
    z.enum(["development", "test", "production"], { error: "use development, test ou production" }).default("development"),
  ),
  LOG_LEVEL: z.preprocess(blankIsMissing, z.enum(LOG_LEVELS, { error: "use debug, info, warn ou error" }).default("info")),
  DATA_DIR: z.preprocess(
    blankIsMissing,
    z.string({ error: "é obrigatória: a pasta onde os dados ficam guardados (veja o .env.example)" }),
  ),
});

export interface AppConfig {
  nodeEnv: "development" | "test" | "production";
  logLevel: LogLevel;
  dataDir: string;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const result = EnvSchema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `- ${issue.path.join(".")}: ${issue.message}`);
    throw new ConfigError(`Configuração inválida. Corrija as variáveis de ambiente:\n${problems.join("\n")}`);
  }
  const { NODE_ENV, LOG_LEVEL, DATA_DIR } = result.data;
  return { nodeEnv: NODE_ENV, logLevel: LOG_LEVEL, dataDir: DATA_DIR.trim() };
}
