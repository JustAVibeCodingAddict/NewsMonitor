/**
 * Coletor Google News RSS (Fase 2, §7.3).
 *
 * - Busca com filtro de tempo (when:1h, 6h, 1d ou 7d) escolhido pela lacuna
 *   desde o último sucesso (mais a sobreposição); idioma e região por consulta.
 * - O link é um redirecionamento do Google: fica como `redirect_unresolved`
 *   e NÃO é resolvido nesta fase.
 * - O nome do veículo vem do elemento <source>; o sufixo " - Veículo" do título
 *   só sai quando bate com esse nome. A descrição (lista de manchetes) não é usada.
 * - Item sem <source> ou sem link é inválido.
 * - Termos do feed: só uso pessoal (docs/sources.md, D-027): guarda só título,
 *   link, veículo e data.
 */

import type { RawDocument } from "../normalization/schemas.js";
import { decodeFeed, parseFeed } from "./feed-parser.js";
import { FEED_CONTENT_TYPES } from "./feed.collector.js";
import { collectorStatus, runScope } from "./scope-runner.js";
import type { Collector, CollectorContext, CollectorResult, ScopeFailure } from "./types.js";

const HOST = "news.google.com";
const HOUR = 3_600_000;

/** Filtro de tempo pela lacuna desde o último sucesso. */
export function whenFilter(lastSuccess: string | null, now: number, overlapMinutes: number, initialHours: number): string {
  const gap = lastSuccess === null ? initialHours * HOUR : now - Date.parse(lastSuccess) + overlapMinutes * 60_000;
  if (gap <= HOUR) return "1h";
  if (gap <= 6 * HOUR) return "6h";
  if (gap <= 24 * HOUR) return "1d";
  return "7d";
}

/** Parâmetros de idioma e região (ex.: pt + BR → hl=pt-BR, gl=BR, ceid=BR:pt-419). */
export function localeParams(language: string, region: string | null): Record<string, string> {
  const gl = region ?? (language === "pt" ? "BR" : "US");
  return { hl: `${language}-${gl}`, gl, ceid: `${gl}:${language === "pt" ? "pt-419" : language}` };
}

/** Tira " - Veículo" do fim do título, só quando é exatamente o nome do veículo. */
export function stripSourceSuffix(title: string, source: string): string {
  const suffix = ` - ${source}`;
  return source && title.endsWith(suffix) ? title.slice(0, -suffix.length) : title;
}

export const googleNewsCollector: Collector = {
  id: "googleNews",
  async collect(ctx: CollectorContext): Promise<CollectorResult> {
    const startedAt = ctx.clock.now();
    const s = ctx.settings["collectors.google_news"];
    const documents: RawDocument[] = [];
    const failures: ScopeFailure[] = [];
    const invalidByReason: Record<string, number> = {};
    const checkpointUpdates: CollectorResult["checkpointUpdates"] = [];
    const counts = { ok: 0, failed: 0, deadline: 0, waiting: 0 };
    let httpRequests = 0;
    let overLimit = 0;

    const queries = ctx.queries.list("googleNews");
    for (const query of queries) {
      const scopeKey = `query:${query.id}`;
      const outcome = await runScope(ctx, "googleNews", scopeKey, HOST, s.min_interval_ms, async (previous) => {
        const when = whenFilter(previous?.last_success_at ?? null, ctx.clock.now(), s.overlap_minutes, s.initial_backfill_hours);
        const params = new URLSearchParams({ q: `${query.query} when:${when}`, ...localeParams(query.language, query.region_hint) });
        httpRequests += 1;
        const response = await ctx.fetch(`https://${HOST}/rss/search?${params}`, { accept: FEED_CONTENT_TYPES });
        return { value: parseFeed(decodeFeed(response.body, response.charset)).items };
      });

      if (outcome.kind === "deadline") counts.deadline += 1;
      else if (outcome.kind === "waiting") counts.waiting += 1;
      else if (outcome.kind === "failed") {
        counts.failed += 1;
        failures.push({ scope_key: scopeKey, ...outcome.error });
        checkpointUpdates.push(outcome.checkpoint);
      } else {
        counts.ok += 1;
        overLimit += Math.max(0, outcome.value.length - s.max_items_per_query);
        for (const item of outcome.value.slice(0, s.max_items_per_query)) {
          if (!item.link || !item.sourceName) {
            const reason = item.link ? "missing_source" : "missing_link";
            invalidByReason[reason] = (invalidByReason[reason] ?? 0) + 1;
            continue;
          }
          let domain: string | null = null;
          try {
            domain = item.sourceUrl ? new URL(item.sourceUrl).hostname : null;
          } catch {
            domain = null;
          }
          documents.push({
            collector: "googleNews",
            scope_key: scopeKey,
            query_key: query.id,
            title: stripSourceSuffix(item.title, item.sourceName),
            url: item.link,
            canonical_url: null,
            base_url: null,
            url_kind: "redirect_unresolved",
            raw_date: item.date,
            raw_updated_date: null,
            date_kind: "source",
            excerpt: null,
            language: query.language,
            source_hint: { source_id: null, domain, name: item.sourceName, country: null },
          });
        }
        checkpointUpdates.push(outcome.checkpoint);
      }
    }

    return {
      collector: "googleNews",
      status: collectorStatus(counts),
      startedAt,
      finishedAt: ctx.clock.now(),
      httpRequests,
      documents,
      invalidByReason,
      failures,
      metrics: {
        queries_available: queries.length,
        queries_succeeded: counts.ok,
        queries_failed: counts.failed,
        queries_waiting: counts.waiting,
        queries_not_started_deadline: counts.deadline,
        items_over_limit: overLimit,
      },
      checkpointUpdates,
      error: null,
    };
  },
};
