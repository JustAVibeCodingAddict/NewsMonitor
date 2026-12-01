/**
 * Serviço de coleta (Fase 2, §9.1).
 *
 *  1. Cria o contexto da execução ("collect"), com o identificador do GitHub.
 *  2. Lê e valida as configurações (settings/ e config/).
 *  3. Sincroniza as fontes sementes (sem sobrescrever nada).
 *  4. Escolhe os coletores (--collectors ou os habilitados).
 *  5. Roda os coletores em paralelo, isolados, com prazo final.
 *  6–7. Normaliza, valida e resolve a fonte de cada documento.
 *  8. Grava os artigos em lotes de 200.
 *  9. Só então grava os checkpoints daquele coletor.
 * 10. Atualiza o estado das fontes de feed.
 * 11. Grava o resultado de cada coletor e encerra a execução com o resumo.
 *
 * Em `dryRun` nada é gravado: coleta, normaliza e devolve o resumo.
 */

import type { Clock } from "../core/clock.js";
import { COLLECTOR_IDS, type CollectorId, type CollectorRunStatus } from "../core/collector-ids.js";
import { ConfigError, describeError, describeIssues } from "../core/errors.js";
import type { Logger } from "../core/logger.js";
import { RunContext } from "../core/run-context.js";
import type { FinalRunStatus, TriggerType } from "../core/run-state.js";
import { unknownAdapters } from "../collectors/feed-adapters.js";
import { ConfigQueryProvider } from "../collectors/query-provider.js";
import { COLLECTORS } from "../collectors/registry.js";
import type { CollectorContext, CollectorResult } from "../collectors/types.js";
import { RateLimiter } from "../http/rate-limiter.js";
import type { SafeFetch } from "../http/safe-fetch.js";
import { normalizeDocument } from "../normalization/normalize.js";
import { NormalizedArticleSchema } from "../normalization/schemas.js";
import { ArticleRepository } from "../repositories/article.repository.js";
import { CheckpointRepository } from "../repositories/checkpoint.repository.js";
import { CollectorRunRepository } from "../repositories/collector-run.repository.js";
import { RunRepository } from "../repositories/run.repository.js";
import { SettingsRepository } from "../repositories/settings.repository.js";
import { SourceRepository } from "../repositories/source.repository.js";
import { COLLECTION_SETTINGS, COLLECTION_SETTING_KEYS, type CollectionSettings } from "../storage/collection-settings.js";
import type { FileStore } from "../storage/file-store.js";
import type { CheckpointRecord, NewArticle, SourceRecord } from "../storage/records.js";
import type { CollectionConfig } from "./collection-config.js";
import { SourceResolver } from "./source-resolver.service.js";

export const BATCH_SIZE = 200;
const MAX_EXAMPLES = 5;

export interface CollectionOptions {
  collectors: readonly CollectorId[] | null;
  dryRun: boolean;
  /** Máximo de documentos por coletor nesta execução (para testes e ensaios). */
  limit: number | null;
  trigger: TriggerType;
  externalRunId: string | null;
  /** Execução agendada: horário previsto e atraso (D-026). */
  schedule?: { cron: string; planned_at: string; delay_minutes: number } | null;
}

export interface CollectionDeps {
  store: FileStore;
  config: CollectionConfig;
  fetch: SafeFetch;
  clock: Clock;
  logger: Logger;
  random?: () => number;
}

export interface CollectorSummary {
  status: CollectorRunStatus;
  documents_received: number;
  documents_valid: number;
  documents_invalid: number;
  articles_inserted: number;
  articles_updated: number;
  articles_changed: number;
  sources_created: number;
}

export interface CollectionOutcome {
  runId: string;
  status: FinalRunStatus;
  collectors: Partial<Record<CollectorId, CollectorSummary>>;
  summary: Record<string, unknown>;
}

const ENABLED_KEY = {
  gdelt: "collectors.gdelt",
  googleNews: "collectors.google_news",
  rss: "collectors.rss",
  officialSources: "collectors.official_sources",
} as const satisfies Record<CollectorId, keyof CollectionSettings>;

async function loadSettings(repo: SettingsRepository): Promise<CollectionSettings> {
  const out: Record<string, unknown> = {};
  for (const key of COLLECTION_SETTING_KEYS) {
    const record = await repo.get(key);
    if (record === null) throw new ConfigError(`Falta settings/${key}.json nos dados. Rode npm run storage:migrate.`);
    const parsed = COLLECTION_SETTINGS[key].schema.safeParse(record.value);
    if (!parsed.success) throw new ConfigError(`settings/${key}.json inválido: ${describeIssues(parsed.error)}`);
    out[key] = parsed.data;
  }
  return out as CollectionSettings;
}

/** Fontes sementes: cadastra as que faltam; as existentes ficam como estão. */
async function syncSeeds(repo: SourceRepository, config: CollectionConfig, dryRun: boolean, now: Date): Promise<{ sources: SourceRecord[]; created: number }> {
  let created = 0;
  const fake: SourceRecord[] = [];
  for (const seed of config.sources) {
    const input = {
      name: seed.name,
      domain: seed.domain,
      base_url: seed.base_url,
      feed_url: seed.feed_url,
      source_type: seed.source_type,
      source_status: "monitored" as const,
      assessment_status: "pending" as const,
      country: seed.country,
      language: seed.language,
      is_primary_source: seed.is_primary_source,
      enabled: true,
      metadata: { seed: true, adapter: seed.adapter, excerpt_allowed: seed.excerpt_allowed },
    };
    if (dryRun) {
      if ((await repo.findByDomain(seed.domain)) === null) {
        const stamp = now.toISOString();
        fake.push({ id: crypto.randomUUID(), ...input, consecutive_failures: 0, last_checked_at: null, last_successful_fetch_at: null, created_at: stamp, updated_at: stamp });
      }
    } else if ((await repo.createIfMissing(input, now)).created) {
      created += 1;
    }
  }
  return { sources: [...(await repo.list()), ...fake], created };
}

function overallStatus(statuses: CollectorRunStatus[], persistFailed: boolean): FinalRunStatus {
  if (persistFailed) return "failed";
  const ran = statuses.filter((s) => s !== "skipped");
  if (ran.length > 0 && ran.every((s) => s === "failed")) return "failed";
  return ran.every((s) => s === "succeeded") ? "succeeded" : "partial";
}

function skipped(id: CollectorId, now: number, why: string): CollectorResult {
  return { collector: id, status: "skipped", startedAt: now, finishedAt: now, httpRequests: 0, documents: [], invalidByReason: {}, failures: [], metrics: { skipped_reason: why }, checkpointUpdates: [], error: null };
}

export async function runCollection(deps: CollectionDeps, options: CollectionOptions): Promise<CollectionOutcome> {
  const { store, config, clock, dryRun } = { ...deps, dryRun: options.dryRun };
  const runs = new RunRepository(store);
  const sourcesRepo = new SourceRepository(store);
  const checkpointsRepo = new CheckpointRepository(store);
  const context = RunContext.create({ workflowName: "collect", triggerType: options.trigger, externalRunId: options.externalRunId, now: () => new Date(clock.now()) });
  const log = deps.logger.child("collect", context.id);

  if (!dryRun) await runs.create(context.snapshot());
  context.start();
  if (!dryRun) await runs.update(context.snapshot());

  try {
    const settings = await loadSettings(new SettingsRepository(store));
    const seeds = await syncSeeds(sourcesRepo, config, dryRun, new Date(clock.now()));
    const badAdapters = unknownAdapters(seeds.sources.map((s) => (typeof s.metadata["adapter"] === "string" ? s.metadata["adapter"] : null)));
    if (badAdapters.length > 0) throw new ConfigError(`Ajuste de feed desconhecido: ${badAdapters.join(", ")}`);

    const wanted = options.collectors ?? COLLECTOR_IDS;
    const checkpoints = new Map<string, CheckpointRecord>();
    for (const id of wanted) for (const cp of await checkpointsRepo.list(id)) checkpoints.set(`${id}|${cp.scope_key}`, cp);

    const start = clock.now();
    const ctx: CollectorContext = {
      runId: context.id,
      clock,
      fetch: deps.fetch,
      limiter: new RateLimiter(clock, settings["collectors.global"].max_concurrency),
      logger: log,
      settings,
      deadline: start + settings["collectors.global"].run_deadline_minutes * 60_000,
      queries: new ConfigQueryProvider(config.keywords),
      sources: seeds.sources,
      countries: config.countries,
      checkpoint: (collector, scope) => checkpoints.get(`${collector}|${scope}`) ?? null,
      ...(deps.random ? { random: deps.random } : {}),
    };

    // Passo 5: coletores em paralelo; a falha de um nunca derruba os outros.
    const settled = await Promise.allSettled(
      wanted.map((id) => (settings[ENABLED_KEY[id]].enabled ? COLLECTORS[id].collect({ ...ctx, logger: log.child(`collector.${id}`, context.id) }) : Promise.resolve(skipped(id, start, "desligado nas configurações")))),
    );
    const results: CollectorResult[] = settled.map((s, i) =>
      s.status === "fulfilled"
        ? s.value
        : { ...skipped(wanted[i]!, start, ""), status: "failed" as const, metrics: {}, error: { code: "COLLECTOR_CRASH", message: describeError(s.reason) } },
    );

    const limits = settings["collection.limits"];
    const resolver = new SourceResolver(sourcesRepo, seeds.sources, { maxNew: limits.max_new_candidate_sources_per_run, runId: context.id, dryRun, now: () => new Date(clock.now()) });
    const articles = new ArticleRepository(store);
    const collectorRuns = new CollectorRunRepository(store);
    const summaries: Partial<Record<CollectorId, CollectorSummary>> = {};
    const examples: Array<{ collector: string; reason: string; host: string | null }> = [];
    let budget = limits.max_documents_per_run;
    let persistFailed = false;

    for (const result of results) {
      const invalid: Record<string, number> = { ...result.invalidByReason };
      const bump = (reason: string, url?: string) => {
        invalid[reason] = (invalid[reason] ?? 0) + 1;
        if (examples.length < MAX_EXAMPLES) {
          let host: string | null = null;
          try {
            host = url ? new URL(url).hostname : null;
          } catch {
            host = null;
          }
          examples.push({ collector: result.collector, reason, host });
        }
      };
      let docs = options.limit === null ? result.documents : result.documents.slice(0, options.limit);
      const overRunLimit = Math.max(0, docs.length - budget);
      docs = docs.slice(0, budget);
      budget -= docs.length;

      const batch: NewArticle[] = [];
      let outOfWindow = 0;
      let futureDates = 0;
      const createdBefore = resolver.created;
      for (const doc of docs) {
        const normalized = normalizeDocument(doc, { now: clock.now(), trackingParams: config.trackingParams, maxItemAgeDays: limits.max_item_age_days, maxFutureSkewHours: limits.max_future_skew_hours });
        if (normalized.kind === "out_of_window") {
          outOfWindow += 1;
          continue;
        }
        if (normalized.kind === "invalid") {
          bump(normalized.reason, doc.url);
          continue;
        }
        if (normalized.futureDate) futureDates += 1;
        const resolution = await resolver.resolve(doc);
        if (resolution.kind !== "ok") {
          bump(resolution.kind, doc.url);
          continue;
        }
        const source = resolution.source;
        const article = {
          ...normalized.article,
          publisher_country: normalized.article.publisher_country ?? (/^[A-Z]{2}$/.test(source.country ?? "") ? source.country : null),
          source_id: source.id,
          first_run_id: context.id,
        };
        const valid = NormalizedArticleSchema.safeParse(article);
        if (!valid.success) {
          bump("invalid_document", doc.url);
          continue;
        }
        batch.push(valid.data);
      }

      const counts = { inserted: 0, updated: 0, changed: 0 };
      let persisted = true;
      if (!dryRun) {
        try {
          for (let i = 0; i < batch.length; i += BATCH_SIZE) {
            const c = await articles.ingest(batch.slice(i, i + BATCH_SIZE), new Date(clock.now()));
            counts.inserted += c.inserted;
            counts.updated += c.updated;
            counts.changed += c.changed;
          }
        } catch (error) {
          persisted = false;
          persistFailed = true;
          context.recordError(error);
          log.error("Falha ao gravar os artigos: os checkpoints deste coletor não avançam", { collector: result.collector, error });
        }
        // Passo 9: checkpoint só depois da gravação confirmada.
        if (persisted) {
          for (const cp of result.checkpointUpdates) await checkpointsRepo.save(cp);
          await updateFeedSources(sourcesRepo, seeds.sources, result.checkpointUpdates, new Date(clock.now()));
        }
      }

      const invalidTotal = Object.values(invalid).reduce((a, b) => a + b, 0);
      const status: CollectorRunStatus = persisted ? result.status : "failed";
      const summary: CollectorSummary = {
        status,
        documents_received: result.documents.length,
        documents_valid: batch.length,
        documents_invalid: invalidTotal,
        articles_inserted: counts.inserted,
        articles_updated: counts.updated,
        articles_changed: counts.changed,
        sources_created: resolver.created - createdBefore,
      };
      summaries[result.collector] = summary;
      const firstFailure = result.error ?? result.failures[0] ?? null;
      const record = {
        id: crypto.randomUUID(),
        run_id: context.id,
        collector: result.collector,
        started_at: new Date(result.startedAt).toISOString(),
        finished_at: new Date(Math.max(result.finishedAt, result.startedAt)).toISOString(),
        duration_ms: Math.max(0, result.finishedAt - result.startedAt),
        http_requests: result.httpRequests,
        ...summary,
        error_code: firstFailure?.code ?? (persisted ? null : "STORAGE_ERROR"),
        error_message: firstFailure ? `${result.failures.length} escopo(s) com falha; primeira: ${firstFailure.message}`.slice(0, 2000) : persisted ? null : "Falha ao gravar os artigos",
        metrics: {
          ...result.metrics,
          invalid_by_reason: invalid,
          out_of_window: outOfWindow,
          future_dates: futureDates,
          documents_over_run_limit: overRunLimit,
          failures: result.failures.slice(0, 20),
        },
      };
      if (!dryRun) await collectorRuns.create(record);
      log.info("Coletor concluído", { collector: result.collector, ...summary });
    }

    const status = overallStatus(Object.values(summaries).map((s) => s.status), persistFailed);
    const totals = Object.values(summaries).reduce((a, s) => ({ inserted: a.inserted + s.articles_inserted, valid: a.valid + s.documents_valid }), { inserted: 0, valid: 0 });
    context.addMetric("collectors", Object.keys(summaries).length);
    context.addMetric("documents_valid", totals.valid);
    context.addMetric("articles_inserted", totals.inserted);
    context.addMetric("sources_created", resolver.created);
    context.addMetric("seeds_created", seeds.created);
    context.addMetric("candidates_dropped_limit", resolver.dropped);
    const summary = { collect: { collectors: summaries, invalid_examples: examples, dry_run: dryRun, schedule: options.schedule ?? null } };
    context.finish(status, { summary });
    if (!dryRun) await runs.update(context.snapshot());
    return { runId: context.id, status, collectors: summaries, summary };
  } catch (error) {
    log.error("A coleta falhou", { error });
    context.recordError(error);
    context.finish("failed", { summary: { collect: { dry_run: dryRun, schedule: options.schedule ?? null } } });
    if (!dryRun) await runs.update(context.snapshot()).catch(() => undefined);
    throw error;
  }
}

/** Passo 10: last_checked_at, last_successful_fetch_at e consecutive_failures das fontes de feed. */
async function updateFeedSources(repo: SourceRepository, sources: readonly SourceRecord[], updates: readonly CheckpointRecord[], now: Date): Promise<void> {
  for (const cp of updates) {
    if (!cp.scope_key.startsWith("source:")) continue;
    const source = sources.find((s) => `source:${s.id}` === cp.scope_key);
    if (!source) continue;
    const next = {
      ...source,
      last_checked_at: cp.last_attempt_at ?? source.last_checked_at,
      last_successful_fetch_at: cp.last_success_at ?? source.last_successful_fetch_at,
      consecutive_failures: cp.consecutive_failures,
    };
    if (next.last_checked_at !== source.last_checked_at || next.last_successful_fetch_at !== source.last_successful_fetch_at || next.consecutive_failures !== source.consecutive_failures) {
      await repo.save(next, now);
    }
  }
}
