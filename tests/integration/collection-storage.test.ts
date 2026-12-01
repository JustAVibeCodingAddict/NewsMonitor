import { createHash, randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { DuplicateRecordError, StorageError } from "../../src/core/errors.js";
import { ArticleRepository } from "../../src/repositories/article.repository.js";
import { CheckpointRepository } from "../../src/repositories/checkpoint.repository.js";
import { CollectorRunRepository } from "../../src/repositories/collector-run.repository.js";
import { SettingsRepository } from "../../src/repositories/settings.repository.js";
import { SourceRepository } from "../../src/repositories/source.repository.js";
import { COLLECTION_SETTING_KEYS } from "../../src/storage/collection-settings.js";
import { FileStore } from "../../src/storage/file-store.js";
import { initialFiles } from "../../src/storage/initial-data.js";
import { migrateData } from "../../src/storage/migrations.js";
import type { NewArticle } from "../../src/storage/records.js";
import { cleanTempDirs, listFiles, makeTempDir } from "./temp-dir.js";

afterEach(cleanTempDirs);

const DAY1 = new Date("2026-12-01T10:00:00.000Z");
const DAY1_LATER = new Date("2026-12-01T22:00:00.000Z");
const DAY2 = new Date("2026-12-02T01:00:00.000Z");
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

function article(overrides: Partial<NewArticle> = {}): NewArticle {
  const url = overrides.canonical_url ?? "https://example.com/noticia";
  return {
    title: "Título",
    title_normalized: "titulo",
    canonical_url: url,
    original_url: url,
    url_hash: sha(url),
    url_kind: "direct",
    source_id: "11111111-1111-4111-8111-111111111111",
    published_at: "2026-12-01T09:00:00.000Z",
    published_at_basis: "source",
    updated_at_source: null,
    language: "pt",
    language_basis: "metadata",
    publisher_country: null,
    excerpt: null,
    content_hash: sha("titulo\n"),
    first_collector: "rss",
    first_query_key: null,
    first_run_id: null,
    ...overrides,
  };
}

/** Dados na versão 1 (como estavam na Fase 1): sem as configurações da coleta. */
async function v1Store(): Promise<FileStore> {
  const store = new FileStore(await makeTempDir());
  for (const file of initialFiles(DAY1)) {
    if (file.path.startsWith("settings/collect")) continue;
    await store.writeText(file.path, file.path.endsWith("schema_version.json") ? file.content.replace('"value": 2', '"value": 1') : file.content, "create");
  }
  return store;
}

describe("migração 1 → 2", () => {
  it("cria as configurações da coleta, muda a versão e é idempotente", async () => {
    const store = await v1Store();
    const settings = new SettingsRepository(store);
    expect((await settings.get("schema_version"))?.value).toBe(1);

    const done = await migrateData(store, DAY1);
    expect(done).toHaveLength(COLLECTION_SETTING_KEYS.length + 1);
    expect((await settings.get("schema_version"))?.value).toBe(2);
    expect((await settings.get("collectors.gdelt"))?.value).toMatchObject({ enabled: true, min_timespan_minutes: 60 });

    const before = await listFiles(store.root);
    expect(await migrateData(store, DAY2)).toEqual([]);
    expect(await listFiles(store.root)).toEqual(before);
  });

  it("não sobrescreve uma configuração que já existe", async () => {
    const store = await v1Store();
    await new SettingsRepository(store).set("collectors.gdelt", { enabled: false }, "desligado à mão", DAY1);
    await migrateData(store, DAY1);
    expect((await new SettingsRepository(store).get("collectors.gdelt"))?.value).toEqual({ enabled: false });
  });

  it("recusa versão desconhecida e dados não inicializados", async () => {
    const store = await v1Store();
    await new SettingsRepository(store).set("schema_version", 99, "teste", DAY1);
    await expect(migrateData(store, DAY1)).rejects.toThrow(/99/);
    await expect(migrateData(new FileStore(await makeTempDir()), DAY1)).rejects.toBeInstanceOf(StorageError);
  });
});

describe("artigos (ingest)", () => {
  it("grava um artigo por URL e não duplica quando os mesmos dados chegam de novo", async () => {
    const store = new FileStore(await makeTempDir());
    const repo = new ArticleRepository(store);
    expect(await repo.ingest([article(), article()], DAY1)).toEqual({ inserted: 1, updated: 0, changed: 0, unchanged: 1 });
    expect(await repo.ingest([article()], DAY1_LATER)).toEqual({ inserted: 0, updated: 0, changed: 0, unchanged: 1 });
    expect(await listFiles(store.root)).toEqual([`articles/${article().url_hash.slice(0, 2)}/${article().url_hash}.json`]);
    const saved = await repo.get(article().url_hash);
    expect(saved).toMatchObject({ seen_count: 1, first_seen_at: DAY1.toISOString(), last_seen_at: DAY1.toISOString() });
  });

  it("atualiza last_seen_at e seen_count no máximo uma vez por dia", async () => {
    const repo = new ArticleRepository(new FileStore(await makeTempDir()));
    await repo.ingest([article()], DAY1);
    expect(await repo.ingest([article()], DAY2)).toEqual({ inserted: 0, updated: 1, changed: 0, unchanged: 0 });
    expect(await repo.get(article().url_hash)).toMatchObject({ seen_count: 2, last_seen_at: DAY2.toISOString(), first_seen_at: DAY1.toISOString() });
  });

  it("preenche campos vazios e só troca a data por uma base mais forte", async () => {
    const repo = new ArticleRepository(new FileStore(await makeTempDir()));
    await repo.ingest([article({ published_at: "2026-12-01T09:30:00.000Z", published_at_basis: "collector_seen" })], DAY1);
    await repo.ingest([article({ published_at: "2026-12-01T08:00:00.000Z", published_at_basis: "source", publisher_country: "BR" })], DAY1);
    expect(await repo.get(article().url_hash)).toMatchObject({ published_at: "2026-12-01T08:00:00.000Z", published_at_basis: "source", publisher_country: "BR" });

    await repo.ingest([article({ published_at: "2026-12-01T09:45:00.000Z", published_at_basis: "collector_seen" })], DAY1);
    expect(await repo.get(article().url_hash)).toMatchObject({ published_at: "2026-12-01T08:00:00.000Z", published_at_basis: "source" });
  });

  it("registra revisão quando o conteúdo muda com base confiável, e ignora com base fraca", async () => {
    const repo = new ArticleRepository(new FileStore(await makeTempDir()));
    await repo.ingest([article()], DAY1);
    const weak = article({ title: "Outro", title_normalized: "outro", content_hash: sha("outro\n"), published_at_basis: "collector_seen" });
    expect((await repo.ingest([weak], DAY1)).changed).toBe(0);
    const strong = article({ title: "Título corrigido", title_normalized: "titulo corrigido", content_hash: sha("titulo corrigido\n") });
    expect(await repo.ingest([strong], DAY1)).toEqual({ inserted: 0, updated: 1, changed: 1, unchanged: 0 });
    expect(await repo.get(article().url_hash)).toMatchObject({ title: "Título corrigido", revision_count: 1, content_changed_at: DAY1.toISOString() });
  });
});

describe("checkpoints, execuções de coletor e fontes", () => {
  it("guarda e lê checkpoints por coletor e escopo", async () => {
    const repo = new CheckpointRepository(new FileStore(await makeTempDir()));
    const checkpoint = {
      collector: "gdelt" as const,
      scope_key: "query:pol-pt",
      last_attempt_at: DAY1.toISOString(),
      last_success_at: DAY1.toISOString(),
      last_item_published_at: null,
      etag: null,
      last_modified: null,
      cursor: null,
      consecutive_failures: 0,
      next_eligible_at: null,
      last_error_code: null,
      updated_at: DAY1.toISOString(),
    };
    await repo.save(checkpoint);
    expect(await repo.get("gdelt", "query:pol-pt")).toEqual(checkpoint);
    expect(await repo.list("gdelt")).toHaveLength(1);
    expect(await repo.get("gdelt", "query:outra")).toBeNull();
    await expect(repo.save({ ...checkpoint, scope_key: "query:../x" })).rejects.toThrow();
  });

  it("grava o resultado de um coletor uma vez só e lista por dia", async () => {
    const repo = new CollectorRunRepository(new FileStore(await makeTempDir()));
    const record = {
      id: randomUUID(),
      run_id: randomUUID(),
      collector: "rss" as const,
      status: "succeeded" as const,
      started_at: DAY1.toISOString(),
      finished_at: DAY1.toISOString(),
      duration_ms: 10,
      http_requests: 1,
      documents_received: 3,
      documents_valid: 3,
      documents_invalid: 0,
      articles_inserted: 3,
      articles_updated: 0,
      articles_changed: 0,
      sources_created: 0,
      error_code: null,
      error_message: null,
      metrics: {},
    };
    await repo.create(record);
    await expect(repo.create(record)).rejects.toBeInstanceOf(DuplicateRecordError);
    expect(await repo.listByDay("2026-12-01")).toEqual([record]);
    expect(await repo.listByDay("2026-12-02")).toEqual([]);
  });

  it("createIfMissing nunca sobrescreve uma fonte existente", async () => {
    const repo = new SourceRepository(new FileStore(await makeTempDir()));
    const input = { name: "G1", domain: "g1.globo.com", base_url: "https://g1.globo.com/", source_type: "publisher" as const };
    const first = await repo.createIfMissing(input, DAY1);
    expect(first.created).toBe(true);
    await repo.save({ ...first.source, name: "G1 (editado)" }, DAY1);
    const second = await repo.createIfMissing(input, DAY2);
    expect(second).toMatchObject({ created: false, source: { name: "G1 (editado)" } });
    expect(await repo.list()).toHaveLength(1);
  });
});
