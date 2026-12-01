/**
 * Auditoria dos dados reais (só leitura): `npm run audit:data -- <pasta da branch data>`.
 *
 * Confere todos os arquivos com os esquemas do projeto e calcula o que o relatório
 * de entrega da Fase 2 pede (§16): volume por coletor e por fonte, taxa de falha,
 * tempo médio, intervalo entre execuções agendadas e sobreposição de execuções.
 * Imprime Markdown.
 *
 * Códigos de saída: 0 tudo certo; 1 arquivo inválido, notícia repetida, fonte
 * candidata fora do padrão ou execuções sobrepostas; 2 uso errado.
 */

import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ZodType } from "zod";
import { EXIT_CONFIG, EXIT_FAILURE, EXIT_OK } from "../src/app.js";
import { urlHash } from "../src/normalization/hash.js";
import { FileStore } from "../src/storage/file-store.js";
import { ArticleRecordSchema, CheckpointRecordSchema, CollectorRunRecordSchema, RunRecordSchema, SourceRecordSchema } from "../src/storage/records.js";

// ---------------------------------------------------------------------------
// Contas puras (testadas em tests/unit/audit-data.test.ts)
// ---------------------------------------------------------------------------

export interface Stats {
  n: number;
  min: number;
  median: number;
  p90: number;
  max: number;
}

/** Resumo de uma lista de números; o percentil 90 é o do "posto mais próximo". */
export function summarize(values: readonly number[]): Stats | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return {
    n: sorted.length,
    min: sorted[0]!,
    median: sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2,
    p90: sorted[Math.ceil(0.9 * sorted.length) - 1]!,
    max: sorted[sorted.length - 1]!,
  };
}

export interface Span {
  id: string;
  started_at: string;
  finished_at: string | null;
}

/** Pares (anterior, seguinte) em que o seguinte começou antes de o anterior terminar. Sem fim registrado = ainda rodando. */
export function findOverlaps(runs: readonly Span[]): [string, string][] {
  const sorted = [...runs].sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
  const pairs: [string, string][] = [];
  let reach: { id: string; end: number } | null = null;
  for (const run of sorted) {
    if (reach !== null && Date.parse(run.started_at) < reach.end) pairs.push([reach.id, run.id]);
    const end = run.finished_at === null ? Infinity : Date.parse(run.finished_at);
    if (reach === null || end > reach.end) reach = { id: run.id, end };
  }
  return pairs;
}

/** Minutos entre inícios consecutivos. */
export function gapsMinutes(startedAt: readonly string[]): number[] {
  const times = startedAt.map((d) => Date.parse(d)).sort((a, b) => a - b);
  return times.slice(1).map((time, i) => Math.round((time - times[i]!) / 60_000));
}

const tally = <T>(items: readonly T[], key: (item: T) => string): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const item of items) out[key(item)] = (out[key(item)] ?? 0) + 1;
  return out;
};

/** `summary.collect.schedule.delay_minutes` do registro da execução, se existir. */
function delayOf(summary: unknown): number | null {
  const collect = (summary as Record<string, unknown> | null)?.["collect"];
  const schedule = (collect as Record<string, unknown> | null | undefined)?.["schedule"];
  const delay = (schedule as Record<string, unknown> | null | undefined)?.["delay_minutes"];
  return typeof delay === "number" ? delay : null;
}

// ---------------------------------------------------------------------------
// Auditoria
// ---------------------------------------------------------------------------

export interface CollectorTotals {
  runs: number;
  with_failure: number;
  received: number;
  valid: number;
  invalid: number;
  inserted: number;
  updated: number;
  sources_created: number;
  mean_ms: number;
}

export interface Audit {
  files: { sources: number; articles: number; collector_runs: number; runs: number; checkpoints: number };
  invalid: string[];
  articles: {
    without_source: number;
    without_dates: number;
    repeated_url_hash: number;
    repeated_url: number;
    hash_mismatch: number;
    revised: number;
    by_collector: Record<string, number>;
    by_source_type: Record<string, number>;
    by_language: Record<string, number>;
    by_date_basis: Record<string, number>;
  };
  sources: {
    candidates: number;
    candidates_out_of_pattern: number;
    seeds: { name: string; type: string; articles: number; failures: number; last_ok: string | null }[];
  };
  collectors: Record<string, CollectorTotals>;
  runs: Record<string, number>;
  collect: { total: number; scheduled: number; overlaps: [string, string][]; gaps_minutes: Stats | null; since_last_slot_minutes: Stats | null };
}

export async function auditData(dataDir: string): Promise<Audit> {
  const store = new FileStore(dataDir);
  await store.ensureRoot();
  const invalid: string[] = [];

  const load = async <T>(folder: string, schema: ZodType<T>): Promise<T[]> => {
    const out: T[] = [];
    for (const path of await store.listJson(folder)) {
      try {
        const parsed = schema.safeParse(JSON.parse((await store.readText(path)) ?? "null"));
        if (parsed.success) out.push(parsed.data);
        else invalid.push(`${path}: ${parsed.error.issues[0]?.message ?? "formato inválido"}`);
      } catch (error) {
        invalid.push(`${path}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return out;
  };

  const sources = await load("sources", SourceRecordSchema);
  const articles = await load("articles", ArticleRecordSchema);
  const collectorRuns = await load("collector-runs", CollectorRunRecordSchema);
  const runs = await load("runs", RunRecordSchema);
  const checkpoints = await load("checkpoints", CheckpointRecordSchema);

  const sourceById = new Map(sources.map((s) => [s.id, s]));
  const repeated = (counts: Record<string, number>) => Object.values(counts).filter((n) => n > 1).length;
  const perSource = tally(articles, (a) => a.source_id);
  const candidates = sources.filter((s) => s.source_status === "candidate");

  const collectors: Record<string, CollectorTotals> = {};
  const totalMs: Record<string, number> = {};
  for (const c of collectorRuns) {
    const t = (collectors[c.collector] ??= { runs: 0, with_failure: 0, received: 0, valid: 0, invalid: 0, inserted: 0, updated: 0, sources_created: 0, mean_ms: 0 });
    t.runs += 1;
    t.with_failure += c.status === "partial" || c.status === "failed" ? 1 : 0;
    t.received += c.documents_received;
    t.valid += c.documents_valid;
    t.invalid += c.documents_invalid;
    t.inserted += c.articles_inserted;
    t.updated += c.articles_updated;
    t.sources_created += c.sources_created;
    totalMs[c.collector] = (totalMs[c.collector] ?? 0) + c.duration_ms;
  }
  for (const [name, t] of Object.entries(collectors)) t.mean_ms = Math.round((totalMs[name] ?? 0) / t.runs);

  const collects = runs.filter((r) => r.workflow_name === "collect");
  const scheduled = collects.filter((r) => r.trigger_type === "scheduled");

  return {
    files: { sources: sources.length, articles: articles.length, collector_runs: collectorRuns.length, runs: runs.length, checkpoints: checkpoints.length },
    invalid,
    articles: {
      without_source: articles.filter((a) => !sourceById.has(a.source_id)).length,
      without_dates: articles.filter((a) => !a.first_seen_at || !a.last_seen_at || !a.published_at_basis).length,
      repeated_url_hash: repeated(tally(articles, (a) => a.url_hash)),
      repeated_url: repeated(tally(articles, (a) => a.canonical_url)),
      hash_mismatch: articles.filter((a) => urlHash(a.canonical_url) !== a.url_hash).length,
      revised: articles.filter((a) => a.revision_count > 0).length,
      by_collector: tally(articles, (a) => a.first_collector),
      by_source_type: tally(articles, (a) => sourceById.get(a.source_id)?.source_type ?? "desconhecida"),
      by_language: tally(articles, (a) => a.language ?? "indefinido"),
      by_date_basis: tally(articles, (a) => a.published_at_basis),
    },
    sources: {
      candidates: candidates.length,
      candidates_out_of_pattern: candidates.filter((s) => !(s.source_type === "other" && s.assessment_status === "pending" && s.feed_url === null && !s.is_primary_source)).length,
      seeds: sources
        .filter((s) => s.metadata["seed"] === true)
        .map((s) => ({ name: s.name, type: s.source_type, articles: perSource[s.id] ?? 0, failures: s.consecutive_failures, last_ok: s.last_successful_fetch_at }))
        .sort((a, b) => b.articles - a.articles),
    },
    collectors,
    runs: tally(runs, (r) => `${r.workflow_name} / ${r.trigger_type}`),
    collect: {
      total: collects.length,
      scheduled: scheduled.length,
      overlaps: findOverlaps(collects),
      gaps_minutes: summarize(gapsMinutes(scheduled.map((r) => r.started_at))),
      since_last_slot_minutes: summarize(scheduled.map((r) => delayOf(r.summary)).filter((d): d is number => d !== null)),
    },
  };
}

export function exitCodeFor(audit: Audit): number {
  const a = audit.articles;
  const problems = audit.invalid.length + a.without_source + a.without_dates + a.repeated_url_hash + a.repeated_url + a.hash_mismatch + audit.sources.candidates_out_of_pattern + audit.collect.overlaps.length;
  return problems === 0 ? EXIT_OK : EXIT_FAILURE;
}

// ---------------------------------------------------------------------------
// Texto (Markdown)
// ---------------------------------------------------------------------------

const fmt = (n: number) => n.toLocaleString("pt-BR");
const cell = (value: string | number) => (typeof value === "number" ? fmt(value) : value);
const table = (head: string[], rows: (string | number)[][]) =>
  [`| ${head.join(" | ")} |`, `| ${head.map((_, i) => (i === 0 ? ":--" : "--:")).join(" | ")} |`, ...rows.map((row) => `| ${row.map(cell).join(" | ")} |`)].join("\n");
const counts = (title: string, byKey: Record<string, number>) => table([title, "Notícias"], Object.entries(byKey).sort(([, a], [, b]) => b - a));
const stats = (s: Stats | null) => (s === null ? "sem dados" : `${s.n} valores; mínimo ${s.min}, mediana ${s.median}, percentil 90 ${s.p90}, máximo ${s.max}`);

export function renderMarkdown(audit: Audit): string {
  const a = audit.articles;
  const lines: string[] = [
    "# Auditoria dos dados",
    "",
    "## Arquivos conferidos com os esquemas do projeto",
    table(["Tipo", "Arquivos"], Object.entries(audit.files)),
    "",
    `**Arquivos inválidos: ${audit.invalid.length}**`,
    ...audit.invalid.slice(0, 10).map((problem) => `- ${problem}`),
    "",
    "## Notícias",
    `- Total: **${fmt(audit.files.articles)}**; sem fonte conhecida: ${a.without_source}; sem datas ou base da data: ${a.without_dates}`,
    `- Repetidas: por hash da URL ${a.repeated_url_hash}, por URL canônica ${a.repeated_url}; hash que não confere com a URL: ${a.hash_mismatch}`,
    `- Com título ou conteúdo revisado pela fonte: ${a.revised}`,
    "",
    counts("Primeiro coletor", a.by_collector),
    "",
    counts("Tipo de fonte", a.by_source_type),
    "",
    counts("Idioma", a.by_language),
    "",
    counts("Base da data", a.by_date_basis),
    "",
    "## Fontes",
    `- Candidatas: ${fmt(audit.sources.candidates)}; fora do padrão mínimo (tipo "other", avaliação pendente, sem feed): ${audit.sources.candidates_out_of_pattern}`,
    "",
    table(["Fonte semente", "Tipo", "Notícias", "Falhas seguidas", "Último sucesso"], audit.sources.seeds.map((s) => [s.name, s.type, s.articles, s.failures, s.last_ok ?? "nunca"])),
    "",
    "## Coletores (soma de todos os registros)",
    table(
      ["Coletor", "Execuções", "Com falha", "Recebidos", "Válidos", "Inválidos", "Novas", "Atualizadas", "Fontes novas", "Tempo médio (s)"],
      Object.entries(audit.collectors).map(([name, t]) => [name, t.runs, `${t.with_failure} (${Math.round((100 * t.with_failure) / t.runs)}%)`, t.received, t.valid, t.invalid, t.inserted, t.updated, t.sources_created, (t.mean_ms / 1000).toFixed(1)]),
    ),
    "",
    "## Execuções do sistema",
    table(["Rotina / disparo", "Execuções"], Object.entries(audit.runs).sort()),
    "",
    `- Coletas: ${audit.collect.total}, das quais agendadas: ${audit.collect.scheduled}`,
    `- Sobreposições entre coletas: **${audit.collect.overlaps.length}**${audit.collect.overlaps.map(([x, y]) => ` (${x} e ${y})`).join("")}`,
    `- Minutos entre coletas agendadas consecutivas: ${stats(audit.collect.gaps_minutes)}`,
    `- Minutos desde o último horário previsto: ${stats(audit.collect.since_last_slot_minutes)}`,
    "",
    "> O registro guarda o tempo desde o **último** horário previsto do cron. Numa coleta de hora em hora isso nunca passa de 59 minutos e **não mede o atraso real**, porque o GitHub não informa para qual horário o evento era. Para o agendamento horário, vale a contagem de execuções agendadas e o intervalo entre elas.",
    "",
  ];
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Comando
// ---------------------------------------------------------------------------

async function main(args: readonly string[]): Promise<number> {
  const [dir, ...rest] = args;
  if (dir === undefined || rest.length > 0) {
    console.error("Uso: npm run audit:data -- <pasta da branch data>");
    return EXIT_CONFIG;
  }
  try {
    const audit = await auditData(dir);
    console.log(renderMarkdown(audit));
    return exitCodeFor(audit);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return EXIT_FAILURE;
  }
}

// Só roda quando é o comando chamado (os testes importam as funções sem rodar a auditoria).
if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.exitCode = await main(process.argv.slice(2));
}
