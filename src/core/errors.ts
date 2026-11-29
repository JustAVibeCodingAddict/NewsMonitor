/**
 * Erros do sistema. As mensagens são em português, sem segredos e sem detalhes
 * internos, porque podem ir para o registro da execução, que é público. O erro
 * técnico original fica em `cause` e só aparece nos logs, depois da limpeza de segredos.
 */

import { redactSecrets } from "./secrets.js";

export class AppError extends Error {
  readonly code: string;

  constructor(code: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
    this.code = code;
  }
}

/** Variável de ambiente ausente ou inválida. */
export class ConfigError extends AppError {
  constructor(message: string, options?: ErrorOptions) {
    super("CONFIG_INVALID", message, options);
  }
}

/** Falha ao ler ou gravar os arquivos de dados. */
export class StorageError extends AppError {
  constructor(message: string, options?: ErrorOptions) {
    super("STORAGE_ERROR", message, options);
  }
}

/** Dado fora do formato (arquivo corrompido ou registro inválido). */
export class DataValidationError extends AppError {
  constructor(message: string, options?: ErrorOptions) {
    super("DATA_INVALID", message, options);
  }
}

/** Já existe um registro com a mesma chave. */
export class DuplicateRecordError extends AppError {
  constructor(message: string, options?: ErrorOptions) {
    super("DUPLICATE_RECORD", message, options);
  }
}

/** Mudança de estado que as regras não permitem. */
export class InvalidTransitionError extends AppError {
  constructor(message: string, options?: ErrorOptions) {
    super("INVALID_TRANSITION", message, options);
  }
}

const MAX_SUMMARY_LENGTH = 2000;

/**
 * Resumo seguro de um erro, para o registro da execução (público). Só erros do
 * sistema mostram a mensagem. Qualquer outro erro vira um aviso genérico, e o
 * detalhe vai só para os logs. Um texto simples é aceito como já descrito.
 */
export function describeError(error: unknown): string {
  const text =
    typeof error === "string"
      ? error
      : error instanceof AppError
        ? `${error.code}: ${error.message}`
        : `UNEXPECTED_ERROR: erro inesperado (${error instanceof Error ? error.name : typeof error})`;
  return redactSecrets(text).slice(0, MAX_SUMMARY_LENGTH);
}

/** Resume os problemas de uma validação: caminho e motivo, nunca os valores recebidos. */
export function describeIssues(error: {
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>;
}): string {
  const text = error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.map(String).join(".") || "(raiz)"}: ${issue.message}`)
    .join("; ");
  return redactSecrets(text);
}
