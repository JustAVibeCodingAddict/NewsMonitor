/**
 * Peça comum dos coletores: roda um escopo (uma consulta ou um feed) com prazo
 * final, disjuntor, ritmo e retentativas, e monta a atualização de checkpoint
 * proposta. Nunca lança erro: devolve o resultado do escopo.
 */

import type { CollectorId } from "../core/collector-ids.js";
import { FetchError } from "../core/errors.js";
import { afterFailure, afterSuccess, isWaiting } from "../http/circuit-breaker.js";
import { DEFAULT_RETRY, isRetryable, withRetry } from "../http/retry.js";
import type { CheckpointRecord } from "../storage/records.js";
import type { CollectorContext } from "./types.js";

export type ScopeOutcome<T> =
  | { kind: "ok"; value: T; checkpoint: CheckpointRecord }
  | { kind: "failed"; error: { code: string; message: string }; checkpoint: CheckpointRecord }
  | { kind: "waiting" }
  | { kind: "deadline" };

export function emptyCheckpoint(collector: CollectorId, scopeKey: string, now: string): CheckpointRecord {
  return {
    collector,
    scope_key: scopeKey,
    last_attempt_at: null,
    last_success_at: null,
    last_item_published_at: null,
    etag: null,
    last_modified: null,
    cursor: null,
    consecutive_failures: 0,
    next_eligible_at: null,
    last_error_code: null,
    updated_at: now,
  };
}

/** Código e mensagem seguros de um erro (a mensagem do FetchError só cita o host). */
export function describeFailure(error: unknown): { code: string; message: string } {
  if (error instanceof FetchError) return { code: error.code, message: error.message };
  return { code: "ERR_PARSE", message: "Falha inesperada ao ler a resposta" };
}

export async function runScope<T>(
  ctx: CollectorContext,
  collector: CollectorId,
  scopeKey: string,
  host: string,
  minIntervalMs: number,
  task: (previous: CheckpointRecord | null) => Promise<{ value: T; update?: Partial<CheckpointRecord> }>,
  shouldRetry: (error: unknown) => boolean = isRetryable,
): Promise<ScopeOutcome<T>> {
  const previous = ctx.checkpoint(collector, scopeKey);
  const start = ctx.clock.now();
  if (start >= ctx.deadline) return { kind: "deadline" };
  if (isWaiting(previous, start)) return { kind: "waiting" };

  const stamp = new Date(start).toISOString();
  const base = { ...(previous ?? emptyCheckpoint(collector, scopeKey, stamp)), last_attempt_at: stamp, updated_at: stamp };
  try {
    const result = await withRetry(
      () => ctx.limiter.run(host, minIntervalMs, () => task(previous)),
      ctx.clock,
      DEFAULT_RETRY,
      ctx.random,
      (error, waitMs) => ctx.logger.warn("Tentando de novo", { scope: scopeKey, code: error.code, wait_ms: waitMs }),
      shouldRetry,
    );
    return {
      kind: "ok",
      value: result.value,
      checkpoint: { ...base, ...afterSuccess(), last_success_at: stamp, last_error_code: null, ...result.update },
    };
  } catch (error) {
    const failure = describeFailure(error);
    const retryAfter = error instanceof FetchError ? error.retryAfterMs : null;
    const breaker = afterFailure(previous, ctx.clock.now(), ctx.settings["collection.circuit_breaker"], retryAfter);
    ctx.logger.warn("Escopo falhou", { scope: scopeKey, code: failure.code });
    return { kind: "failed", error: failure, checkpoint: { ...base, ...breaker, last_error_code: failure.code } };
  }
}

/** Estado do coletor a partir dos escopos: todos ok → succeeded; nenhum ok → failed; misto ou prazo → partial. */
export function collectorStatus(counts: { ok: number; failed: number; deadline: number }): "succeeded" | "partial" | "failed" {
  if (counts.failed === 0 && counts.deadline === 0) return "succeeded";
  if (counts.ok === 0 && counts.deadline === 0) return "failed";
  return "partial";
}
