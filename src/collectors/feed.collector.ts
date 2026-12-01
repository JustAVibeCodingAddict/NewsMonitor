/**
 * Coletores de feeds (Fase 2, §7.4 e §7.5). O mesmo código serve a dois coletores:
 *   rss              fontes com feed que NÃO são oficiais
 *   officialSources  fontes oficiais (source_type = official)
 *
 * Usa pedido condicional (ETag/Last-Modified do checkpoint); 304 é sucesso sem
 * documentos. Não segue os links dos itens nem baixa páginas.
 */

import type { CollectorId } from "../core/collector-ids.js";
import { parseDate } from "../normalization/date.js";
import type { RawDocument } from "../normalization/schemas.js";
import type { SourceRecord } from "../storage/records.js";
import { FEED_ADAPTERS } from "./feed-adapters.js";
import { decodeFeed, parseFeed } from "./feed-parser.js";
import { collectorStatus, runScope } from "./scope-runner.js";
import type { Collector, CollectorContext, CollectorResult, ScopeFailure } from "./types.js";

export const FEED_CONTENT_TYPES = [
  "application/rss+xml",
  "application/atom+xml",
  "application/rdf+xml",
  "application/xml",
  "text/xml",
] as const;

const STALE_MS = 7 * 24 * 3_600_000;

function settingsFor(ctx: CollectorContext, id: CollectorId) {
  return id === "rss" ? ctx.settings["collectors.rss"] : ctx.settings["collectors.official_sources"];
}

/** Fontes que este coletor lê nesta execução: as que esperam há mais tempo primeiro. */
export function selectFeedSources(ctx: CollectorContext, id: CollectorId): SourceRecord[] {
  const official = id === "officialSources";
  const chosen = ctx.sources.filter(
    (s) => s.enabled && s.feed_url !== null && (s.source_type === "official") === official && s.source_status !== "blocked",
  );
  const lastAttempt = (s: SourceRecord) => ctx.checkpoint(id, `source:${s.id}`)?.last_attempt_at ?? "";
  return chosen.sort((a, b) => lastAttempt(a).localeCompare(lastAttempt(b))).slice(0, settingsFor(ctx, id).max_feeds_per_run);
}

function toDocuments(id: CollectorId, source: SourceRecord, finalUrl: string, xml: string, maxItems: number) {
  const feed = parseFeed(xml);
  const adapterName = typeof source.metadata["adapter"] === "string" ? source.metadata["adapter"] : null;
  const adapter = adapterName ? FEED_ADAPTERS[adapterName] : undefined;
  const excerptAllowed = source.metadata["excerpt_allowed"] === true;
  const invalid: Record<string, number> = {};
  const documents: RawDocument[] = [];
  for (const original of feed.items.slice(0, maxItems)) {
    const item = adapter ? adapter(original) : original;
    if (!item.link) {
      invalid["missing_link"] = (invalid["missing_link"] ?? 0) + 1;
      continue;
    }
    documents.push({
      collector: id,
      scope_key: `source:${source.id}`,
      query_key: null,
      title: item.title,
      url: item.link,
      canonical_url: null,
      base_url: finalUrl,
      url_kind: "direct",
      raw_date: item.date,
      raw_updated_date: item.updated,
      date_kind: "source",
      excerpt: excerptAllowed ? item.description : null,
      language: item.language || source.language,
      source_hint: { source_id: source.id, domain: source.domain, name: source.name, country: source.country },
    });
  }
  return { documents, invalid, overLimit: Math.max(0, feed.items.length - maxItems), format: feed.format };
}

export function createFeedCollector(id: "rss" | "officialSources"): Collector {
  return {
    id,
    async collect(ctx: CollectorContext): Promise<CollectorResult> {
      const startedAt = ctx.clock.now();
      const settings = settingsFor(ctx, id);
      const documents: RawDocument[] = [];
      const invalidByReason: Record<string, number> = {};
      const failures: ScopeFailure[] = [];
      const checkpointUpdates: CollectorResult["checkpointUpdates"] = [];
      const counts = { ok: 0, failed: 0, deadline: 0, waiting: 0, notModified: 0 };
      const staleFeeds: string[] = [];
      let httpRequests = 0;
      let overLimit = 0;

      const sources = selectFeedSources(ctx, id);
      // Feeds de hosts diferentes rodam em paralelo; o RateLimiter cuida da concorrência e do intervalo por host.
      await Promise.all(
        sources.map(async (source) => {
          const scopeKey = `source:${source.id}`;
          const host = new URL(source.feed_url!).hostname;
          const outcome = await runScope(ctx, id, scopeKey, host, settings.per_host_min_interval_ms, async (previous) => {
            httpRequests += 1;
            const response = await ctx.fetch(source.feed_url!, {
              accept: FEED_CONTENT_TYPES,
              etag: previous?.etag ?? null,
              lastModified: previous?.last_modified ?? null,
            });
            if (response.notModified) {
              return { value: null, update: { etag: response.etag ?? previous?.etag ?? null, last_modified: response.lastModified ?? previous?.last_modified ?? null } };
            }
            const parsed = toDocuments(id, source, response.url, decodeFeed(response.body, response.charset), settings.max_items_per_feed);
            return { value: parsed, update: { etag: response.etag, last_modified: response.lastModified } };
          });

          if (outcome.kind === "deadline") counts.deadline += 1;
          else if (outcome.kind === "waiting") counts.waiting += 1;
          else if (outcome.kind === "failed") {
            counts.failed += 1;
            failures.push({ scope_key: scopeKey, ...outcome.error });
            checkpointUpdates.push(outcome.checkpoint);
          } else {
            counts.ok += 1;
            const parsed = outcome.value;
            if (parsed === null) counts.notModified += 1;
            else {
              documents.push(...parsed.documents);
              overLimit += parsed.overLimit;
              for (const [reason, n] of Object.entries(parsed.invalid)) invalidByReason[reason] = (invalidByReason[reason] ?? 0) + n;
              const newest = parsed.documents.map((d) => parseDate(d.raw_date)?.date.getTime() ?? 0).reduce((a, b) => Math.max(a, b), 0);
              if (newest > 0) outcome.checkpoint.last_item_published_at = new Date(newest).toISOString();
              // Alerta: feed respondeu, mas o item mais novo tem mais de 7 dias.
              if (newest === 0 || ctx.clock.now() - newest > STALE_MS) staleFeeds.push(source.domain);
            }
            checkpointUpdates.push(outcome.checkpoint);
          }
        }),
      );

      return {
        collector: id,
        status: collectorStatus(counts),
        startedAt,
        finishedAt: ctx.clock.now(),
        httpRequests,
        documents,
        invalidByReason,
        failures,
        metrics: {
          feeds_selected: sources.length,
          feeds_succeeded: counts.ok,
          feeds_not_modified: counts.notModified,
          feeds_failed: counts.failed,
          feeds_waiting: counts.waiting,
          feeds_not_started_deadline: counts.deadline,
          items_over_limit: overLimit,
          stale_feeds: staleFeeds,
        },
        checkpointUpdates,
        error: null,
      };
    },
  };
}
