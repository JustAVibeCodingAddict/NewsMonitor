/**
 * Disjuntor por escopo (Fase 2, §6.5). Depois de `failure_threshold` falhas
 * seguidas, o escopo (uma consulta ou um feed) espera: 30 min, depois 60, 120...
 * até `max_backoff_hours`. Escopo em espera é registrado como `skipped`, não
 * como falha. Um sucesso zera tudo. Nada é apagado por causa de falhas.
 */

export interface BreakerSettings {
  failure_threshold: number;
  base_backoff_minutes: number;
  max_backoff_hours: number;
}

export interface BreakerState {
  consecutive_failures: number;
  next_eligible_at: string | null;
}

const MINUTE = 60_000;

/** true se o escopo ainda está em espera. */
export function isWaiting(state: BreakerState | null, now: number): boolean {
  return state?.next_eligible_at != null && Date.parse(state.next_eligible_at) > now;
}

export function afterSuccess(): BreakerState {
  return { consecutive_failures: 0, next_eligible_at: null };
}

/** Estado depois de uma falha. `retryAfterMs` (pedido pelo servidor) também adia o escopo. */
export function afterFailure(state: BreakerState | null, now: number, settings: BreakerSettings, retryAfterMs: number | null = null): BreakerState {
  const failures = (state?.consecutive_failures ?? 0) + 1;
  let until = retryAfterMs !== null ? now + retryAfterMs : null;
  if (failures >= settings.failure_threshold) {
    const exponent = failures - settings.failure_threshold;
    const wait = Math.min(settings.base_backoff_minutes * MINUTE * 2 ** exponent, settings.max_backoff_hours * 60 * MINUTE);
    until = Math.max(until ?? 0, now + wait);
  }
  return { consecutive_failures: failures, next_eligible_at: until === null ? null : new Date(until).toISOString() };
}
