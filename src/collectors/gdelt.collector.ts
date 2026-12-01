/**
 * Coletor GDELT DOC 2.0 (Fase 2, §7.2, com os ajustes da D-027).
 *
 * - Janela: tempo desde o último sucesso + sobreposição, entre
 *   `min_timespan_minutes` (60, porque 15 foi recusado) e `max_timespan_hours`.
 *   Primeira vez: `initial_backfill_hours`.
 * - Rodízio: no máximo `max_queries_per_run` consultas, as que esperam há mais
 *   tempo primeiro. Depois de `stop_after_consecutive_429` recusas seguidas, o
 *   GDELT para nesta execução (as outras consultas ficam para a próxima).
 * - Recusa (429) não é repetida na hora: o GDELT demora ~12 s para responder
 *   cada recusa. Tempo esgotado e 5xx seguem a regra normal de retentativas.
 * - Erros chegam com HTTP 200 e texto (ex.: "Timespan is too short."): o texto
 *   de limite vira ERR_HTTP_429; outro texto vira ERR_SCHEMA; JSON quebrado vira ERR_PARSE.
 * - `seendate` é a hora em que o GDELT VIU o artigo: base `collector_seen`.
 * - O GDELT só procura na tradução em inglês (D-034): os termos das consultas dele são em
 *   inglês e `sourcelang:` (vindo de `query.language`) escolhe o idioma da publicação.
 *   Consulta aceita e vazia é válida, mas fica listada em `metrics.empty`.
 */

import { z } from "zod";
import { FetchError } from "../core/errors.js";
import { isRetryable } from "../http/retry.js";
import type { RawDocument } from "../normalization/schemas.js";
import { normalizeForMatch } from "../normalization/text.js";
import { collectorStatus, runScope } from "./scope-runner.js";
import type { Collector, CollectorContext, CollectorResult, CountryName, ScopeFailure } from "./types.js";

const ENDPOINT = "https://api.gdeltproject.org/api/v2/doc/doc";
const HOST = "api.gdeltproject.org";
const MINUTE = 60_000;

const ArticleSchema = z.object({
  url: z.string().min(1),
  title: z.string(),
  seendate: z.string(),
  domain: z.string().optional(),
  language: z.string().optional(),
  sourcecountry: z.string().optional(),
});
const ResponseSchema = z.object({ articles: z.array(z.unknown()).optional() });

const SOURCE_LANG: Readonly<Record<string, string>> = { pt: "portuguese", en: "english" };

/** Mapa de nome de país (en/pt/apelidos, sem acento) para o código ISO. */
export function countryIndex(countries: readonly CountryName[]): Map<string, string> {
  const index = new Map<string, string>();
  for (const c of countries) {
    for (const name of [c.name_en, c.name_pt, ...(c.aliases ?? [])]) index.set(normalizeForMatch(name), c.code);
  }
  return index;
}

/** Interpreta o corpo da resposta. Devolve os itens brutos ou lança FetchError. */
export function parseGdeltBody(text: string): unknown[] {
  const body = text.trim();
  if (body === "" || body === "{}") return [];
  if (!body.startsWith("{")) {
    if (/limit requests/i.test(body)) throw new FetchError("ERR_HTTP_429", "GDELT: limite de pedidos (resposta em texto)");
    throw new FetchError("ERR_SCHEMA", `GDELT recusou a consulta: ${body.slice(0, 120)}`);
  }
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    throw new FetchError("ERR_PARSE", "GDELT: JSON inválido");
  }
  const parsed = ResponseSchema.safeParse(json);
  if (!parsed.success) throw new FetchError("ERR_SCHEMA", "GDELT: resposta fora do formato esperado");
  return parsed.data.articles ?? [];
}

/** Janela da consulta, em minutos. */
export function timespanMinutes(lastSuccess: string | null, now: number, s: CollectorContext["settings"]["collectors.gdelt"]): number {
  const wanted = lastSuccess === null ? s.initial_backfill_hours * 60 : Math.ceil((now - Date.parse(lastSuccess)) / MINUTE) + s.overlap_minutes;
  return Math.min(Math.max(wanted, s.min_timespan_minutes), s.max_timespan_hours * 60);
}

export const gdeltCollector: Collector = {
  id: "gdelt",
  async collect(ctx: CollectorContext): Promise<CollectorResult> {
    const startedAt = ctx.clock.now();
    const s = ctx.settings["collectors.gdelt"];
    const countries = countryIndex(ctx.countries);
    const documents: RawDocument[] = [];
    const failures: ScopeFailure[] = [];
    const invalidByReason: Record<string, number> = {};
    const checkpointUpdates: CollectorResult["checkpointUpdates"] = [];
    const counts = { ok: 0, failed: 0, deadline: 0, waiting: 0 };
    const saturated: string[] = [];
    const empty: string[] = [];
    const unknownCountries = new Set<string>();
    let httpRequests = 0;
    let consecutive429 = 0;
    let stoppedByRateLimit = false;
    let notRunThisTime = 0;

    const lastAttempt = (id: string) => ctx.checkpoint("gdelt", `query:${id}`)?.last_attempt_at ?? "";
    const queries = ctx.queries.list("gdelt").sort((a, b) => lastAttempt(a.id).localeCompare(lastAttempt(b.id)));
    const selected = queries.slice(0, s.max_queries_per_run);
    notRunThisTime += queries.length - selected.length;

    for (const query of selected) {
      if (stoppedByRateLimit) {
        notRunThisTime += 1;
        continue;
      }
      const scopeKey = `query:${query.id}`;
      const outcome = await runScope(
        ctx,
        "gdelt",
        scopeKey,
        HOST,
        s.min_interval_ms,
        async (previous) => {
          const minutes = timespanMinutes(previous?.last_success_at ?? null, ctx.clock.now(), s);
          const lang = SOURCE_LANG[query.language];
          const params = new URLSearchParams({
            query: lang ? `${query.query} sourcelang:${lang}` : query.query,
            mode: "ArtList",
            format: "json",
            sort: "DateDesc",
            maxrecords: String(s.max_records),
            timespan: `${minutes}min`,
          });
          httpRequests += 1;
          const response = await ctx.fetch(`${ENDPOINT}?${params}`, {
            accept: ["application/json", "text/html", "text/plain"],
            timeoutMs: s.timeout_ms,
          });
          return { value: parseGdeltBody(response.body.toString("utf8")) };
        },
        (error) => !(error instanceof FetchError && error.code === "ERR_HTTP_429") && isRetryable(error),
      );

      if (outcome.kind === "deadline") counts.deadline += 1;
      else if (outcome.kind === "waiting") counts.waiting += 1;
      else if (outcome.kind === "failed") {
        counts.failed += 1;
        failures.push({ scope_key: scopeKey, ...outcome.error });
        checkpointUpdates.push(outcome.checkpoint);
        consecutive429 = outcome.error.code === "ERR_HTTP_429" ? consecutive429 + 1 : 0;
        if (consecutive429 >= s.stop_after_consecutive_429) stoppedByRateLimit = true;
      } else {
        counts.ok += 1;
        consecutive429 = 0;
        const items = outcome.value;
        if (items.length >= s.max_records) saturated.push(query.id);
        if (items.length === 0) empty.push(query.id);
        let newest = 0;
        for (const raw of items) {
          const article = ArticleSchema.safeParse(raw);
          if (!article.success) {
            invalidByReason["gdelt_item_schema"] = (invalidByReason["gdelt_item_schema"] ?? 0) + 1;
            continue;
          }
          const a = article.data;
          const countryName = a.sourcecountry?.trim() ?? "";
          const country = countryName ? (countries.get(normalizeForMatch(countryName)) ?? null) : null;
          if (countryName && country === null) unknownCountries.add(countryName);
          const seen = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(a.seendate);
          if (seen) newest = Math.max(newest, Date.UTC(+seen[1]!, +seen[2]! - 1, +seen[3]!, +seen[4]!, +seen[5]!, +seen[6]!));
          documents.push({
            collector: "gdelt",
            scope_key: scopeKey,
            query_key: query.id,
            title: a.title,
            url: a.url,
            canonical_url: null,
            base_url: null,
            url_kind: "direct",
            raw_date: a.seendate,
            raw_updated_date: null,
            date_kind: "collector_seen",
            excerpt: null,
            language: a.language ?? null,
            source_hint: { source_id: null, domain: a.domain ?? null, name: null, country },
          });
        }
        if (newest > 0) outcome.checkpoint.last_item_published_at = new Date(newest).toISOString();
        checkpointUpdates.push(outcome.checkpoint);
      }
    }

    const status = collectorStatus(counts);
    return {
      collector: "gdelt",
      status: stoppedByRateLimit && status === "succeeded" ? "partial" : status,
      startedAt,
      finishedAt: ctx.clock.now(),
      httpRequests,
      documents,
      invalidByReason,
      failures,
      metrics: {
        queries_available: queries.length,
        queries_selected: selected.length,
        queries_succeeded: counts.ok,
        queries_failed: counts.failed,
        queries_waiting: counts.waiting,
        queries_left_for_next_run: notRunThisTime + counts.deadline,
        stopped_by_rate_limit: stoppedByRateLimit,
        saturated,
        empty,
        unknown_countries: [...unknownCountries].slice(0, 20),
      },
      checkpointUpdates,
      error: null,
    };
  },
};
