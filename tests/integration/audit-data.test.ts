/**
 * A auditoria lê arquivos de verdade: uma coleta real (pasta temporária, respostas
 * REAIS de tests/fixtures) é gravada, auditada, e depois estragada de propósito.
 */

import { readFileSync } from "node:fs";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { auditData, exitCodeFor, renderMarkdown } from "../../scripts/audit-data.js";
import type { Clock } from "../../src/core/clock.js";
import { FetchError } from "../../src/core/errors.js";
import { Logger } from "../../src/core/logger.js";
import type { SafeFetch } from "../../src/http/safe-fetch.js";
import { loadCollectionConfig } from "../../src/services/collection-config.js";
import { runCollection } from "../../src/services/collection.service.js";
import { FileStore } from "../../src/storage/file-store.js";
import { cleanTempDirs, makeTempDir, seedInitialData } from "./temp-dir.js";

afterEach(cleanTempDirs);

const FEEDS: Record<string, string> = {
  "https://g1.globo.com/rss/g1/": "rss/g1.xml",
  "https://feeds.bbci.co.uk/news/rss.xml": "rss/bbc-news.xml",
  "https://www.poder360.com.br/feed/": "rss/poder360.xml",
};

// Só 3 dos 10 feeds respondem; os outros dão 404 (a coleta fica "parcial", como na vida real).
const fetchFeeds: SafeFetch = async (url) => {
  const file = FEEDS[url];
  if (file === undefined) throw new FetchError("ERR_HTTP_4XX", "404", { status: 404 });
  return { status: 200, url, notModified: false, body: readFileSync(`tests/fixtures/${file}`), contentType: "application/xml", charset: null, etag: null, lastModified: null, redirects: 0 };
};

async function collectedStore() {
  const store = new FileStore(await makeTempDir());
  await seedInitialData(store);
  let now = Date.parse("2026-12-01T00:00:00Z");
  const clock: Clock = { now: () => now, sleep: async (ms) => void (now += ms) };
  const logger = new Logger({ level: "error", module: "teste", write: () => undefined });
  const outcome = await runCollection(
    { store, config: loadCollectionConfig(), fetch: fetchFeeds, clock, logger },
    { collectors: ["rss"], dryRun: false, limit: null, trigger: "manual", externalRunId: "github-actions:1:1:collect" },
  );
  return { store, outcome };
}

describe("auditoria dos dados", () => {
  it("dados de uma coleta de verdade passam sem problema e os números batem com o resultado da coleta", async () => {
    const { store, outcome } = await collectedStore();
    const audit = await auditData(store.root);

    expect(audit.invalid).toEqual([]);
    expect(audit.articles.without_source + audit.articles.without_dates + audit.articles.repeated_url + audit.articles.repeated_url_hash + audit.articles.hash_mismatch).toBe(0);
    expect(audit.files.articles).toBeGreaterThan(0);
    expect(audit.files.articles).toBe(outcome.collectors.rss?.articles_inserted);
    expect(audit.articles.by_collector).toEqual({ rss: audit.files.articles });
    expect(audit.collectors["rss"]).toMatchObject({ runs: 1, with_failure: 1, inserted: audit.files.articles }); // 7 feeds deram 404: coleta parcial
    expect(audit.collect).toMatchObject({ total: 1, scheduled: 0, overlaps: [], gaps_minutes: null });
    expect(audit.sources.seeds).toHaveLength(15);
    expect(exitCodeFor(audit)).toBe(0);

    const text = renderMarkdown(audit);
    expect(text).toContain("# Auditoria dos dados");
    expect(text).toContain("Sobreposições entre coletas: **0**");
  });

  it("acusa arquivo ilegível e notícia repetida (e sai com código 1)", async () => {
    const { store } = await collectedStore();
    const [first] = await store.listJson("articles");
    await mkdir(join(store.root, "articles/zz"), { recursive: true });
    await copyFile(join(store.root, first!), join(store.root, "articles/zz/copia.json"));
    await writeFile(join(store.root, "articles/zz/quebrado.json"), "{ isto não é json", "utf8");

    const audit = await auditData(store.root);
    expect(audit.invalid).toHaveLength(1);
    expect(audit.invalid[0]).toContain("articles/zz/quebrado.json");
    expect(audit.articles.repeated_url_hash).toBe(1);
    expect(audit.articles.repeated_url).toBe(1);
    expect(exitCodeFor(audit)).toBe(1);
  });

  it("pasta que não existe dá erro claro", async () => {
    await expect(auditData("/pasta/que/nao/existe")).rejects.toThrow(/DATA_DIR/);
  });
});
