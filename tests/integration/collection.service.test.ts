/**
 * Serviço de coleta com gravação de verdade (pasta temporária) e transporte
 * simulado servindo as respostas REAIS de tests/fixtures.
 */

import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import type { Clock } from "../../src/core/clock.js";
import { FetchError, StorageError } from "../../src/core/errors.js";
import { Logger } from "../../src/core/logger.js";
import { scheduleDelay } from "../../src/core/schedule.js";
import type { FetchResult, SafeFetch } from "../../src/http/safe-fetch.js";
import { ArticleRepository } from "../../src/repositories/article.repository.js";
import { CheckpointRepository } from "../../src/repositories/checkpoint.repository.js";
import { CollectorRunRepository } from "../../src/repositories/collector-run.repository.js";
import { RunRepository } from "../../src/repositories/run.repository.js";
import { SettingsRepository } from "../../src/repositories/settings.repository.js";
import { SourceRepository } from "../../src/repositories/source.repository.js";
import { loadCollectionConfig } from "../../src/services/collection-config.js";
import { runCollection, type CollectionOptions } from "../../src/services/collection.service.js";
import { FileStore } from "../../src/storage/file-store.js";
import { parseArgs } from "../../scripts/collect.js";
import { cleanTempDirs, listFiles, makeTempDir, seedInitialData } from "./temp-dir.js";

afterEach(cleanTempDirs);

const config = loadCollectionConfig();
const NOW = Date.parse("2026-12-01T00:00:00Z");
const fixture = (p: string) => readFileSync(`tests/fixtures/${p}`);
const FEEDS: Record<string, string> = {
  "https://g1.globo.com/rss/g1/": "rss/g1.xml",
  "https://feeds.folha.uol.com.br/emcimadahora/rss091.xml": "rss/folha-iso-8859-1.xml",
  "https://rss.uol.com.br/feed/noticias.xml": "rss/uol-sem-declaracao.xml",
  "https://feeds.bbci.co.uk/portuguese/rss.xml": "rss/bbc-portuguese.xml",
  "https://www.poder360.com.br/feed/": "rss/poder360.xml",
  "https://feeds.bbci.co.uk/news/rss.xml": "rss/bbc-news.xml",
  "https://www.theguardian.com/world/rss": "rss/guardian.xml",
  "https://rss.dw.com/xml/rss-en-all": "rss/dw.xml",
  "https://www.france24.com/en/rss": "rss/france24.xml",
  "https://www.euronews.com/rss": "rss/euronews.xml",
  "https://agenciabrasil.ebc.com.br/rss/ultimasnoticias/feed.xml": "official/agenciabrasil.xml",
  "https://www.camara.leg.br/noticias/rss/ultimas-noticias": "official/camara.xml",
  "https://www12.senado.leg.br/noticias/rss": "official/senado.xml",
  "https://www.bcb.gov.br/api/feed/sitebcb/sitefeeds/noticias": "atom/bcb.xml",
  "https://www.nasa.gov/feed/": "official/nasa.xml",
};

function transport(overrides: { gdelt?: () => FetchResult | Error; feed?: (url: string) => FetchResult | Error | null } = {}): SafeFetch {
  return async (url) => {
    const res = (body: Buffer, extra: Partial<FetchResult> = {}): FetchResult => ({ status: 200, url, notModified: false, body, contentType: "application/xml", charset: null, etag: null, lastModified: null, redirects: 0, ...extra });
    let out: FetchResult | Error | null;
    if (url.startsWith("https://api.gdeltproject.org/")) out = overrides.gdelt ? overrides.gdelt() : res(fixture("gdelt/normal.json"), { contentType: "application/json" });
    else if (url.startsWith("https://news.google.com/")) out = res(fixture("google-news/pt.xml"));
    else out = overrides.feed?.(url) ?? (FEEDS[url] ? res(fixture(FEEDS[url]!), { charset: url.includes("uol") ? "iso-8859-1" : null }) : new FetchError("ERR_HTTP_4XX", "404", { status: 404 }));
    if (out instanceof Error) throw out;
    return out;
  };
}

async function setup(store?: FileStore) {
  const s = store ?? new FileStore(await makeTempDir());
  if (!store) await seedInitialData(s);
  let now = NOW;
  const clock: Clock = { now: () => now, sleep: async (ms) => void (now += ms) };
  return { store: s, clock, logger: new Logger({ level: "error", module: "teste", write: () => undefined }) };
}

const options = (overrides: Partial<CollectionOptions> = {}): CollectionOptions => ({ collectors: null, dryRun: false, limit: null, trigger: "manual", externalRunId: null, ...overrides });

describe("coleta completa", () => {
  it("grava artigos dos 4 coletores, com fonte, datas e base da data, e registra tudo", async () => {
    const env = await setup();
    const outcome = await runCollection({ ...env, config, fetch: transport(), random: () => 0.5 }, options({ externalRunId: "github-actions:1:1:collect" }));
    expect(outcome.status).toBe("succeeded");
    expect(Object.keys(outcome.collectors).sort()).toEqual(["gdelt", "googleNews", "officialSources", "rss"]);
    expect(outcome.collectors.rss).toMatchObject({ status: "succeeded", documents_received: 30, documents_valid: 30, articles_inserted: 30 });
    expect(outcome.collectors.officialSources?.articles_inserted).toBe(14); // Banco Central: 1 dos 3 itens tem mais de 7 dias (fora da janela)
    expect(outcome.collectors.gdelt?.articles_inserted).toBe(5); // as 8 consultas trazem os mesmos 5 artigos
    expect(outcome.collectors.googleNews?.documents_valid).toBeGreaterThan(0);

    const files = await listFiles(env.store.root);
    const articleFiles = files.filter((f) => f.startsWith("articles/"));
    const repo = new ArticleRepository(env.store);
    for (const path of articleFiles) {
      const article = (await repo.get(path.split("/")[2]!.replace(".json", "")))!;
      expect(article.source_id).toMatch(/^[0-9a-f-]{36}$/);
      expect(Date.parse(article.first_seen_at)).toBeGreaterThanOrEqual(NOW);
      expect(["source", "source_date_only", "collector_seen", "unknown"]).toContain(article.published_at_basis);
    }
    const sources = await new SourceRepository(env.store).list();
    expect(sources.filter((s) => s.metadata["seed"] === true)).toHaveLength(15);
    const candidates = sources.filter((s) => s.source_status === "candidate");
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates[0]).toMatchObject({ source_type: "other", assessment_status: "pending", enabled: true });
    expect(candidates[0]!.metadata["run_id"]).toBe(outcome.runId);

    expect(await new CollectorRunRepository(env.store).listByDay("2026-12-01")).toHaveLength(4);
    expect((await new CheckpointRepository(env.store).list("rss")).length).toBe(10);
    const run = (await new RunRepository(env.store).get(outcome.runId, "2026-12-01T00:00:00.000Z"))!;
    expect(run).toMatchObject({ workflow_name: "collect", status: "succeeded", external_run_id: "github-actions:1:1:collect" });
    expect(run.summary["metrics"]).toMatchObject({ seeds_created: 15 });
  });

  it("idempotência: a mesma coleta de novo não cria nem muda artigos", async () => {
    const env = await setup();
    await runCollection({ ...env, config, fetch: transport() }, options());
    const before = (await listFiles(env.store.root)).filter((f) => f.startsWith("articles/"));
    const snapshot = before.map((f) => readFileSync(`${env.store.root}/${f}`, "utf8"));
    const second = await runCollection({ ...env, config, fetch: transport() }, options());
    expect(Object.values(second.collectors).reduce((a, s) => a + s.articles_inserted + s.articles_updated, 0)).toBe(0);
    const after = (await listFiles(env.store.root)).filter((f) => f.startsWith("articles/"));
    expect(after).toEqual(before);
    expect(after.map((f) => readFileSync(`${env.store.root}/${f}`, "utf8"))).toEqual(snapshot);
  });

  it("a falha de um coletor não interrompe os outros", async () => {
    const env = await setup();
    const outcome = await runCollection({ ...env, config, fetch: transport({ gdelt: () => new FetchError("ERR_TIMEOUT", "tempo esgotado") }), random: () => 0.5 }, options());
    expect(outcome.status).toBe("partial");
    expect(outcome.collectors.gdelt?.status).toBe("failed");
    expect(outcome.collectors.rss?.articles_inserted).toBe(30);
  });

  it("retomada: falha de gravação não avança o checkpoint, e a execução seguinte recupera os documentos", async () => {
    const env = await setup();
    class FailingStore extends FileStore {
      override async writeRecord<T>(path: string, ...rest: Parameters<FileStore["writeRecord"]> extends [string, ...infer R] ? R : never): Promise<T> {
        if (path.startsWith("articles/")) throw new StorageError("disco cheio (simulado)");
        return super.writeRecord(path, ...(rest as [never, never, never])) as Promise<T>;
      }
    }
    const failing = new FailingStore(env.store.root);
    const first = await runCollection({ ...env, store: failing, config, fetch: transport() }, options({ collectors: ["rss"] }));
    expect(first.status).toBe("failed");
    expect(await new CheckpointRepository(env.store).list("rss")).toEqual([]);
    expect((await listFiles(env.store.root)).some((f) => f.startsWith("articles/"))).toBe(false);

    const second = await runCollection({ ...env, config, fetch: transport() }, options({ collectors: ["rss"] }));
    expect(second.status).toBe("succeeded");
    expect(second.collectors.rss?.articles_inserted).toBe(30);
    expect((await new CheckpointRepository(env.store).list("rss")).length).toBe(10);
  });

  it("feed indisponível, feed vazio, resposta malformada e timeout: partial, e as fontes registram a falha", async () => {
    const env = await setup();
    const feed = (url: string) => {
      if (url.includes("g1.globo")) return new FetchError("ERR_HTTP_5XX", "HTTP 503", { status: 503 });
      if (url.includes("theguardian")) return new FetchError("ERR_TIMEOUT", "tempo esgotado");
      if (url.includes("dw.com")) return { status: 200, url, notModified: false, body: Buffer.from("<rss><channel>"), contentType: "text/xml", charset: null, etag: null, lastModified: null, redirects: 0 };
      if (url.includes("france24")) return { status: 200, url, notModified: false, body: Buffer.from('<rss version="2.0"><channel><title>x</title></channel></rss>'), contentType: "text/xml", charset: null, etag: null, lastModified: null, redirects: 0 };
      return null;
    };
    const outcome = await runCollection({ ...env, config, fetch: transport({ feed }), random: () => 0.5 }, options({ collectors: ["rss"] }));
    expect(outcome.status).toBe("partial");
    expect(outcome.collectors.rss).toMatchObject({ status: "partial", articles_inserted: 18 });
    const g1 = (await new SourceRepository(env.store).findByDomain("g1.globo.com"))!;
    expect(g1).toMatchObject({ consecutive_failures: 1, last_successful_fetch_at: null });
    const runs = await new CollectorRunRepository(env.store).listByDay("2026-12-01");
    expect(runs[0]!.error_code).toMatch(/^ERR_/);
    expect((runs[0]!.metrics["failures"] as unknown[]).length).toBe(3);
  });

  it("modo de ensaio (--dry-run) não grava nada", async () => {
    const env = await setup();
    const before = await listFiles(env.store.root);
    const outcome = await runCollection({ ...env, config, fetch: transport() }, options({ dryRun: true, limit: 2 }));
    expect(outcome.collectors.rss?.documents_valid).toBe(2);
    expect(await listFiles(env.store.root)).toEqual(before);
  });

  it("coletor desligado nas configurações fica skipped; configuração faltando é erro de configuração", async () => {
    const env = await setup();
    const settings = new SettingsRepository(env.store);
    const gdelt = (await settings.get("collectors.gdelt"))!;
    await settings.set("collectors.gdelt", { ...(gdelt.value as object), enabled: false }, gdelt.description);
    const outcome = await runCollection({ ...env, config, fetch: transport() }, options({ collectors: ["gdelt", "rss"] }));
    expect(outcome.collectors.gdelt?.status).toBe("skipped");
    expect(outcome.status).toBe("succeeded");

    await env.store.delete("settings/collection.limits.json");
    await expect(runCollection({ ...env, config, fetch: transport() }, options())).rejects.toThrow(/storage:migrate/);
  });
});

describe("linha de comando e atraso do agendamento", () => {
  it("lê as opções e recusa as inválidas", () => {
    expect(parseArgs(["--collectors", "rss,gdelt", "--dry-run", "--limit", "5", "--trigger", "scheduled"])).toEqual({ collectors: ["rss", "gdelt"], dryRun: true, limit: 5, trigger: "scheduled", scheduleCron: null });
    expect(() => parseArgs(["--collectors", "twitter"])).toThrow(/desconhecido/);
    expect(() => parseArgs(["--limit", "0"])).toThrow();
    expect(() => parseArgs(["--qualquer"])).toThrow(/desconhecida/);
  });

  it("calcula o horário previsto e o atraso", () => {
    expect(scheduleDelay("22 * * * *", new Date("2026-12-01T10:58:00Z"))).toEqual({ cron: "22 * * * *", planned_at: "2026-12-01T10:22:00.000Z", delay_minutes: 36 });
    expect(scheduleDelay("22 * * * *", new Date("2026-12-01T10:05:00Z"))?.planned_at).toBe("2026-12-01T09:22:00.000Z");
    expect(scheduleDelay("17 6 * * *", new Date("2026-12-01T15:31:00Z"))).toMatchObject({ planned_at: "2026-12-01T06:17:00.000Z", delay_minutes: 554 });
    expect(scheduleDelay("*/5 * * * *", new Date())).toBeNull();
  });
});
