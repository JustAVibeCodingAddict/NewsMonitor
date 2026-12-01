/**
 * Configurações da coleta guardadas em `settings/` (tabela system_settings, Fase 2, §4.3).
 *
 * Ficam nos dados, e não no código, para que seja possível desligar um coletor
 * (`enabled: false`) sem mudar o programa. A migração 1→2 grava os valores
 * iniciais; a coleta valida tudo com estes esquemas antes de começar.
 */

import { z } from "zod";

const ms = z.number().int().positive();
const positive = z.number().int().positive();

const FeedCollectorSettings = z.strictObject({
  enabled: z.boolean(),
  per_host_min_interval_ms: ms,
  max_items_per_feed: positive,
  max_feeds_per_run: positive,
});

export const COLLECTION_SETTINGS = {
  "collectors.global": {
    schema: z.strictObject({
      max_concurrency: positive.max(16),
      default_timeout_ms: ms,
      max_response_bytes: positive.max(20_000_000),
      max_redirects: z.number().int().min(0).max(10),
      user_agent: z.string().min(10).max(200),
      run_deadline_minutes: positive.max(24),
    }),
    initial: {
      max_concurrency: 4,
      default_timeout_ms: 15000,
      max_response_bytes: 5000000,
      max_redirects: 5,
      user_agent: "NewsMonitor/0.2 (+https://github.com/JustAVibeCodingAddict/NewsMonitor; coleta pessoal)",
      run_deadline_minutes: 20,
    },
    description: "Limites gerais de rede da coleta (Fase 2, §4.3).",
  },
  "collectors.gdelt": {
    schema: z.strictObject({
      enabled: z.boolean(),
      max_records: positive.max(250),
      min_interval_ms: ms,
      timeout_ms: ms,
      overlap_minutes: z.number().int().nonnegative(),
      initial_backfill_hours: positive,
      max_timespan_hours: positive,
      min_timespan_minutes: positive,
      max_queries_per_run: positive,
      stop_after_consecutive_429: positive,
    }),
    initial: {
      enabled: true,
      max_records: 250,
      min_interval_ms: 6000,
      timeout_ms: 30000,
      overlap_minutes: 15,
      initial_backfill_hours: 6,
      max_timespan_hours: 24,
      // D-027: o GDELT recusou janela de 15 minutos ("Timespan is too short").
      min_timespan_minutes: 60,
      // D-027: o GDELT recusa a maioria dos pedidos vindos do GitHub; poucas consultas por execução, em rodízio.
      max_queries_per_run: 8,
      stop_after_consecutive_429: 3,
    },
    description: "Coletor GDELT DOC 2.0. Com enabled=false o coletor não roda.",
  },
  "collectors.google_news": {
    schema: z.strictObject({
      enabled: z.boolean(),
      min_interval_ms: ms,
      max_items_per_query: positive,
      overlap_minutes: z.number().int().nonnegative(),
      initial_backfill_hours: positive,
    }),
    initial: { enabled: true, min_interval_ms: 3000, max_items_per_query: 100, overlap_minutes: 15, initial_backfill_hours: 6 },
    description: "Coletor Google News RSS. Com enabled=false o coletor não roda.",
  },
  "collectors.rss": {
    schema: FeedCollectorSettings,
    initial: { enabled: true, per_host_min_interval_ms: 2000, max_items_per_feed: 100, max_feeds_per_run: 150 },
    description: "Coletor de feeds RSS/Atom de veículos. Com enabled=false o coletor não roda.",
  },
  "collectors.official_sources": {
    schema: FeedCollectorSettings,
    initial: { enabled: true, per_host_min_interval_ms: 2000, max_items_per_feed: 100, max_feeds_per_run: 150 },
    description: "Coletor de fontes oficiais. Com enabled=false o coletor não roda.",
  },
  "collection.limits": {
    schema: z.strictObject({
      max_new_candidate_sources_per_run: positive,
      max_documents_per_run: positive,
      max_item_age_days: positive,
      max_future_skew_hours: positive,
    }),
    initial: { max_new_candidate_sources_per_run: 200, max_documents_per_run: 5000, max_item_age_days: 7, max_future_skew_hours: 24 },
    description: "Limites por execução da coleta.",
  },
  "collection.circuit_breaker": {
    schema: z.strictObject({
      failure_threshold: positive,
      base_backoff_minutes: positive,
      max_backoff_hours: positive,
    }),
    initial: { failure_threshold: 5, base_backoff_minutes: 30, max_backoff_hours: 24 },
    description: "Disjuntor: depois de failure_threshold falhas seguidas, o escopo espera (backoff exponencial).",
  },
} as const;

export type CollectionSettingKey = keyof typeof COLLECTION_SETTINGS;
export type CollectionSettings = {
  [K in CollectionSettingKey]: z.infer<(typeof COLLECTION_SETTINGS)[K]["schema"]>;
};

export const COLLECTION_SETTING_KEYS = Object.keys(COLLECTION_SETTINGS) as CollectionSettingKey[];
