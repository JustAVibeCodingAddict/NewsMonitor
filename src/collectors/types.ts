/**
 * Interface comum dos coletores (Fase 2, §7.1).
 *
 * Coletores só COLETAM: recebem tudo pelo contexto (configurações, fontes,
 * consultas, checkpoints, rede) e devolvem documentos brutos e as
 * atualizações de checkpoint PROPOSTAS. Quem grava é o serviço de coleta, que
 * só aplica os checkpoints depois que os artigos foram gravados.
 */

import type { Clock } from "../core/clock.js";
import type { CollectorId, CollectorRunStatus } from "../core/collector-ids.js";
import type { Logger } from "../core/logger.js";
import type { RateLimiter } from "../http/rate-limiter.js";
import type { SafeFetch } from "../http/safe-fetch.js";
import type { RawDocument } from "../normalization/schemas.js";
import type { CollectionSettings } from "../storage/collection-settings.js";
import type { CheckpointRecord, SourceRecord } from "../storage/records.js";
import type { QueryProvider } from "./query-provider.js";

export interface CountryName {
  code: string;
  name_pt: string;
  name_en: string;
  aliases?: readonly string[] | undefined;
}

export interface CollectorContext {
  runId: string;
  clock: Clock;
  fetch: SafeFetch;
  limiter: RateLimiter;
  logger: Logger;
  settings: CollectionSettings;
  /** Horário (ms) em que a coleta precisa parar de começar coisas novas. */
  deadline: number;
  queries: QueryProvider;
  sources: readonly SourceRecord[];
  countries: readonly CountryName[];
  checkpoint(collector: CollectorId, scopeKey: string): CheckpointRecord | null;
  /** Para os testes: sorteio da variação das esperas. */
  random?: () => number;
}

export interface ScopeFailure {
  scope_key: string;
  code: string;
  message: string;
}

export interface CollectorResult {
  collector: CollectorId;
  status: CollectorRunStatus;
  startedAt: number;
  finishedAt: number;
  httpRequests: number;
  documents: RawDocument[];
  /** Itens recusados já na leitura (ex.: sem link), por motivo. */
  invalidByReason: Record<string, number>;
  failures: ScopeFailure[];
  metrics: Record<string, unknown>;
  /** Checkpoints a gravar SOMENTE depois que os artigos forem gravados. */
  checkpointUpdates: CheckpointRecord[];
  error: { code: string; message: string } | null;
}

export interface Collector {
  readonly id: CollectorId;
  collect(ctx: CollectorContext): Promise<CollectorResult>;
}
