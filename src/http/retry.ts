/**
 * Retentativas (Fase 2, §6.4): até 3 tentativas para tempo esgotado, falha
 * passageira de DNS, 5xx, 408 e 429. Espera exponencial (1 s, 2 s, 4 s...,
 * até 30 s) com 20% de variação. Retry-After é respeitado até 120 s; acima
 * disso não espera: devolve o erro, e quem chamou marca `next_eligible_at`.
 */

import type { Clock } from "../core/clock.js";
import { FetchError } from "../core/errors.js";

export interface RetryOptions {
  attempts: number;
  baseMs: number;
  factor: number;
  maxMs: number;
  jitter: number;
  maxRetryAfterMs: number;
}

export const DEFAULT_RETRY: RetryOptions = { attempts: 3, baseMs: 1000, factor: 2, maxMs: 30000, jitter: 0.2, maxRetryAfterMs: 120000 };

export function isRetryable(error: unknown): boolean {
  if (!(error instanceof FetchError)) return false;
  switch (error.code) {
    case "ERR_TIMEOUT":
    case "ERR_HTTP_5XX":
    case "ERR_HTTP_429":
      return true;
    case "ERR_DNS":
      return error.transient;
    case "ERR_HTTP_4XX":
      return error.status === 408;
    default:
      return false;
  }
}

/** Espera antes da tentativa `attempt` (1 = primeira repetição). */
export function backoffMs(attempt: number, options: RetryOptions, random: () => number): number {
  const base = Math.min(options.maxMs, options.baseMs * options.factor ** (attempt - 1));
  return Math.round(base * (1 + options.jitter * (2 * random() - 1)));
}

export async function withRetry<T>(
  task: (attempt: number) => Promise<T>,
  clock: Clock,
  options: RetryOptions = DEFAULT_RETRY,
  random: () => number = Math.random,
  onRetry?: (error: FetchError, waitMs: number) => void,
  shouldRetry: (error: unknown) => boolean = isRetryable,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await task(attempt);
    } catch (error) {
      if (attempt >= options.attempts || !shouldRetry(error)) throw error;
      const fetchError = error as FetchError;
      if (fetchError.retryAfterMs !== null && fetchError.retryAfterMs > options.maxRetryAfterMs) throw error;
      const wait = fetchError.retryAfterMs ?? backoffMs(attempt, options, random);
      onRetry?.(fetchError, wait);
      await clock.sleep(wait);
    }
  }
}
