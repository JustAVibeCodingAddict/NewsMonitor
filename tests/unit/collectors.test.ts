/**
 * Coletores com as respostas REAIS de tests/fixtures (transporte simulado:
 * nenhum acesso à rede). As variações (DOCTYPE, truncada etc.) são feitas
 * alterando os arquivos reais, e cada teste diz qual alteração fez.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ConfigQueryProvider } from "../../src/collectors/query-provider.js";
import { FEED_ADAPTERS, unknownAdapters } from "../../src/collectors/feed-adapters.js";
import { decodeFeed, parseFeed } from "../../src/collectors/feed-parser.js";
import { gdeltCollector, parseGdeltBody, timespanMinutes } from "../../src/collectors/gdelt.collector.js";
import { googleNewsCollector, localeParams, stripSourceSuffix, whenFilter } from "../../src/collectors/google-news.collector.js";
import { COLLECTORS } from "../../src/collectors/registry.js";
import type { CollectorContext } from "../../src/collectors/types.js";
import type { Clock } from "../../src/core/clock.js";
import { FetchError } from "../../src/core/errors.js";
import { Logger } from "../../src/core/logger.js";
import { RateLimiter } from "../../src/http/rate-limiter.js";
import type { FetchRequest, FetchResult, SafeFetch } from "../../src/http/safe-fetch.js";
import { loadCollectionConfig } from "../../src/services/collection-config.js";
import { COLLECTION_SETTINGS, type CollectionSettings } from "../../src/storage/collection-settings.js";
import type { CheckpointRecord, SourceRecord } from "../../src/storage/records.js";

const fixture = (path: string) => readFileSync(`tests/fixtures/${path}`);
const NOW = Date.parse("2026-12-01T00:00:00Z");
const config = loadCollectionConfig();

function settings(overrides: Partial<{ [K in keyof CollectionSettings]: Partial<CollectionSettings[K]> }> = {}): CollectionSettings {
  const out = {} as Record<string, unknown>;
  for (const [key, def] of Object.entries(COLLECTION_SETTINGS)) out[key] = { ...def.initial, ...(overrides as Record<string, object>)[key] };
  return out as CollectionSettings;
}

function source(i: number, seed: (typeof config.sources)[number]): SourceRecord {
  return {
    id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    name: seed.name,
    domain: seed.domain,
    base_url: seed.base_url,
    feed_url: seed.feed_url,
    source_type: seed.source_type,
    source_status: "monitored",
    assessment_status: "pending",
    country: seed.country,
    language: seed.language,
    is_primary_source: seed.is_primary_source,
    enabled: true,
    consecutive_failures: 0,
    last_checked_at: null,
    last_successful_fetch_at: null,
    metadata: { adapter: seed.adapter, excerpt_allowed: seed.excerpt_allowed },
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
  };
}
const SOURCES = config.sources.map((seed, i) => source(i + 1, seed));
const FIXTURE_BY_DOMAIN: Record<string, string> = {
  "g1.globo.com": "rss/g1.xml", "www1.folha.uol.com.br": "rss/folha-iso-8859-1.xml", "noticias.uol.com.br": "rss/uol-sem-declaracao.xml",
  "bbc.com": "rss/bbc-portuguese.xml", "poder360.com.br": "rss/poder360.xml", "bbc.co.uk": "rss/bbc-news.xml",
  "theguardian.com": "rss/guardian.xml", "dw.com": "rss/dw.xml", "france24.com": "rss/france24.xml", "euronews.com": "rss/euronews.xml",
  "agenciabrasil.ebc.com.br": "official/agenciabrasil.xml", "camara.leg.br": "official/camara.xml", "www12.senado.leg.br": "official/senado.xml",
  "bcb.gov.br": "atom/bcb.xml", "nasa.gov": "official/nasa.xml",
};

const ok = (url: string, body: Buffer | string, extra: Partial<FetchResult> = {}): FetchResult => ({
  status: 200, url, notModified: false, body: Buffer.from(body), contentType: "application/xml", charset: null, etag: null, lastModified: null, redirects: 0, ...extra,
});

/** Transporte simulado: devolve a resposta escolhida pela função `route`. */
function context(route: (url: string, req: FetchRequest) => FetchResult | Error, overrides: Partial<CollectorContext> = {}) {
  let now = NOW;
  const clock: Clock = { now: () => now, sleep: async (ms) => void (now += ms) };
  const calls: string[] = [];
  const fetch: SafeFetch = async (url, req) => {
    calls.push(url);
    const result = route(url, req);
    if (result instanceof Error) throw result;
    return result;
  };
  const checkpoints = new Map<string, CheckpointRecord>();
  const ctx: CollectorContext = {
    runId: "11111111-1111-4111-8111-111111111111",
    clock,
    fetch,
    limiter: new RateLimiter(clock, 4),
    logger: new Logger({ level: "error", module: "teste", write: () => undefined }),
    settings: settings(),
    deadline: NOW + 20 * 60_000,
    queries: new ConfigQueryProvider(config.keywords),
    sources: SOURCES,
    countries: config.countries,
    checkpoint: (c, scope) => checkpoints.get(`${c}|${scope}`) ?? null,
    random: () => 0.5,
    ...overrides,
  };
  return { ctx, calls, checkpoints };
}

const feedRoute = (url: string): FetchResult | Error => {
  const src = SOURCES.find((s) => s.feed_url === url);
  if (!src) return new FetchError("ERR_HTTP_4XX", "404", { status: 404 });
  const path = FIXTURE_BY_DOMAIN[src.domain]!;
  return ok(url, fixture(path), { charset: path.startsWith("rss/uol") ? "iso-8859-1" : null, etag: `"${src.domain}"` });
};

describe("leitura de feeds (respostas reais)", () => {
  it.each(Object.values(FIXTURE_BY_DOMAIN))("%s: 3 itens com título e link", (path) => {
    const feed = parseFeed(decodeFeed(fixture(path), path.includes("uol") ? "iso-8859-1" : null));
    expect(feed.items).toHaveLength(3);
    for (const item of feed.items) {
      expect(item.title.length).toBeGreaterThan(0);
      expect(item.link).toMatch(/^https?:\/\//);
    }
  });

  it("reconhece Atom (Banco Central) e acentos em ISO-8859-1 (Folha e UOL)", () => {
    expect(parseFeed(decodeFeed(fixture("atom/bcb.xml"), null)).format).toBe("atom");
    expect(parseFeed(decodeFeed(fixture("rss/folha-iso-8859-1.xml"), null)).items[0]!.title).toContain("Decoração");
    expect(parseFeed(decodeFeed(fixture("rss/uol-sem-declaracao.xml"), "iso-8859-1")).items[0]!.title).toContain("países");
  });

  it("RSS 1.0 (exemplo escrito à mão: nenhuma fonte escolhida usa este formato)", () => {
    const rdf = `<?xml version="1.0"?><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel rdf:about="https://x.com/"><title>X</title><dc:language>pt-BR</dc:language></channel><item rdf:about="https://x.com/1"><title>Um</title><link>https://x.com/1</link><dc:date>2026-11-30T10:00:00Z</dc:date></item></rdf:RDF>`;
    const feed = parseFeed(rdf);
    expect(feed.format).toBe("rss1");
    expect(feed.items[0]).toMatchObject({ title: "Um", link: "https://x.com/1", date: "2026-11-30T10:00:00Z", language: "pt-BR" });
  });

  it("alteração: DOCTYPE ou ENTITY no começo → recusado antes da leitura", () => {
    const real = decodeFeed(fixture("rss/g1.xml"), null);
    const doctype = real.replace("<rss", '<!DOCTYPE rss [<!ENTITY x SYSTEM "file:///etc/passwd">]><rss');
    expect(() => parseFeed(doctype)).toThrowError(expect.objectContaining({ code: "ERR_PARSE" }));
    expect(() => parseFeed(real.replace("<rss", '<!ENTITY a "b"><rss'))).toThrowError(expect.objectContaining({ code: "ERR_PARSE" }));
  });

  it("alteração: feed truncado na metade e XML malformado → ERR_PARSE", () => {
    const real = decodeFeed(fixture("rss/guardian.xml"), null);
    expect(() => parseFeed(real.slice(0, Math.floor(real.length / 2)))).toThrowError(expect.objectContaining({ code: "ERR_PARSE" }));
    expect(() => parseFeed(real.replace("</channel>", "</canal>"))).toThrowError(expect.objectContaining({ code: "ERR_PARSE" }));
  });

  it("página HTML no lugar do feed → ERR_CONTENT_TYPE", () => {
    expect(() => parseFeed("<html><body>oi</body></html>")).toThrowError(expect.objectContaining({ code: "ERR_CONTENT_TYPE" }));
  });

  it("alteração: item sem data e com entidades", () => {
    const real = decodeFeed(fixture("official/camara.xml"), null)
      .replace(/<pubDate>[^<]*<\/pubDate>/, "")
      .replace(/<title><!\[CDATA\[[^\]]*\]\]><\/title>/, "<title>Câmara &amp; Senado &#8212; teste</title>");
    const item = parseFeed(real).items[0]!;
    expect(item.date).toBeNull();
    expect(item.title).toBe("Câmara & Senado &#8212; teste");
  });

  it("ajustes: Folha recorta o link real e UOL corrige o fuso", () => {
    const folha = parseFeed(decodeFeed(fixture("rss/folha-iso-8859-1.xml"), null)).items[0]!;
    expect(FEED_ADAPTERS["folha"]!(folha).link).toMatch(/^https:\/\/www1\.folha\.uol\.com\.br\//);
    const uol = parseFeed(decodeFeed(fixture("rss/uol-sem-declaracao.xml"), "iso-8859-1")).items[0]!;
    expect(FEED_ADAPTERS["uol"]!(uol).date).toBe("Seg, 30 Nov 2026 20:01:21 -0300");
    expect(unknownAdapters(["folha", null, "inventado"])).toEqual(["inventado"]);
  });
});

describe("coletores rss e officialSources", () => {
  it("rss lê os 10 veículos, oficiais lê as 5 fontes oficiais", async () => {
    const { ctx, calls } = context(feedRoute);
    const rss = await COLLECTORS.rss.collect(ctx);
    expect(rss.status).toBe("succeeded");
    expect(rss.metrics["feeds_selected"]).toBe(10);
    expect(rss.documents).toHaveLength(30);
    expect(calls).toHaveLength(10);
    const official = await COLLECTORS.officialSources.collect(context(feedRoute).ctx);
    expect(official.documents).toHaveLength(15);
    expect(official.documents.every((d) => d.collector === "officialSources")).toBe(true);
    expect(rss.checkpointUpdates).toHaveLength(10);
    expect(rss.checkpointUpdates[0]!.etag).toMatch(/^"/);
  });

  it("o artigo de feed pertence à fonte do feed e só leva trecho quando permitido", async () => {
    const official = await COLLECTORS.officialSources.collect(context(feedRoute).ctx);
    const camara = official.documents.find((d) => d.source_hint.domain === "camara.leg.br")!;
    const agencia = official.documents.find((d) => d.source_hint.domain === "agenciabrasil.ebc.com.br")!;
    expect(camara.source_hint.source_id).toBe(SOURCES.find((s) => s.domain === "camara.leg.br")!.id);
    expect(agencia.excerpt).toBeNull();
    expect(official.documents.find((d) => d.source_hint.domain === "www12.senado.leg.br")!.base_url).toBe("https://www12.senado.leg.br/noticias/rss");
  });

  it("falha de um feed não interrompe os outros (partial)", async () => {
    const g1 = SOURCES.find((s) => s.domain === "g1.globo.com")!;
    const { ctx } = context((url) => (url === g1.feed_url ? new FetchError("ERR_HTTP_5XX", "HTTP 503", { status: 503 }) : feedRoute(url)));
    const result = await COLLECTORS.rss.collect(ctx);
    expect(result.status).toBe("partial");
    expect(result.documents).toHaveLength(27);
    expect(result.failures).toEqual([{ scope_key: `source:${g1.id}`, code: "ERR_HTTP_5XX", message: "HTTP 503" }]);
    const failed = result.checkpointUpdates.find((c) => c.scope_key === `source:${g1.id}`)!;
    expect(failed).toMatchObject({ consecutive_failures: 1, last_error_code: "ERR_HTTP_5XX" });
  });

  it("304: sucesso sem documentos, mandando o ETag guardado", async () => {
    const sent: Array<string | null | undefined> = [];
    const { ctx, checkpoints } = context((url, req) => {
      sent.push(req.etag);
      return ok(url, "", { status: 304, notModified: true, etag: req.etag ?? null });
    });
    for (const s of SOURCES) checkpoints.set(`rss|source:${s.id}`, { collector: "rss", scope_key: `source:${s.id}`, last_attempt_at: null, last_success_at: null, last_item_published_at: null, etag: '"v1"', last_modified: null, cursor: null, consecutive_failures: 0, next_eligible_at: null, last_error_code: null, updated_at: "2026-11-30T00:00:00.000Z" });
    const result = await COLLECTORS.rss.collect(ctx);
    expect(result).toMatchObject({ status: "succeeded", documents: [] });
    expect(result.metrics["feeds_not_modified"]).toBe(10);
    expect(sent.every((e) => e === '"v1"')).toBe(true);
  });

  it("feed em espera pelo disjuntor é pulado, sem contar como falha", async () => {
    const { ctx, checkpoints, calls } = context(feedRoute);
    const g1 = SOURCES.find((s) => s.domain === "g1.globo.com")!;
    checkpoints.set(`rss|source:${g1.id}`, { collector: "rss", scope_key: `source:${g1.id}`, last_attempt_at: null, last_success_at: null, last_item_published_at: null, etag: null, last_modified: null, cursor: null, consecutive_failures: 5, next_eligible_at: "2026-12-01T01:00:00.000Z", last_error_code: "ERR_TIMEOUT", updated_at: "2026-11-30T00:00:00.000Z" });
    const result = await COLLECTORS.rss.collect(ctx);
    expect(result.status).toBe("succeeded");
    expect(result.metrics["feeds_waiting"]).toBe(1);
    expect(calls).not.toContain(g1.feed_url);
  });

  it("limite de itens por feed e prazo final", async () => {
    const limited = await COLLECTORS.rss.collect(context(feedRoute, { settings: settings({ "collectors.rss": { max_items_per_feed: 1 } }) }).ctx);
    expect(limited.documents).toHaveLength(10);
    expect(limited.metrics["items_over_limit"]).toBe(20);
    const late = await COLLECTORS.rss.collect(context(feedRoute, { deadline: NOW - 1 }).ctx);
    expect(late.status).toBe("partial");
    expect(late.metrics["feeds_not_started_deadline"]).toBe(10);
  });
});

describe("GDELT", () => {
  const gdeltOnly = (body: string | Buffer, status = 200) => (url: string): FetchResult | Error =>
    status === 429 ? new FetchError("ERR_HTTP_429", "HTTP 429", { status }) : ok(url, body, { contentType: "application/json" });

  it("lê a resposta real: data de detecção, idioma e país do veículo", async () => {
    const { ctx, calls } = context(gdeltOnly(fixture("gdelt/normal.json")));
    const result = await gdeltCollector.collect(ctx);
    expect(result.status).toBe("succeeded");
    expect(calls).toHaveLength(8);
    expect(calls[0]).toContain("timespan=360min");
    expect(calls[0]).toContain("sourcelang%3Aportuguese");
    const doc = result.documents[0]!;
    expect(doc).toMatchObject({ collector: "gdelt", date_kind: "collector_seen", raw_date: "20261130T223000Z", language: "Portuguese", excerpt: null });
    expect(doc.source_hint).toEqual({ source_id: null, domain: "g1.globo.com", name: null, country: "BR" });
    expect(result.metrics["queries_left_for_next_run"]).toBe(16);
  });

  it("aviso de limite em texto (HTTP 200) vira ERR_HTTP_429; erro de consulta vira ERR_SCHEMA; vazio é válido", () => {
    expect(() => parseGdeltBody(fixture("gdelt/rate-limit.txt").toString())).toThrowError(expect.objectContaining({ code: "ERR_HTTP_429" }));
    expect(() => parseGdeltBody(fixture("gdelt/timespan-too-short.txt").toString())).toThrowError(expect.objectContaining({ code: "ERR_SCHEMA" }));
    expect(() => parseGdeltBody('{"articles": [ {"url"')).toThrowError(expect.objectContaining({ code: "ERR_PARSE" }));
    expect(parseGdeltBody("")).toEqual([]);
    expect(parseGdeltBody("{}")).toEqual([]);
    expect(parseGdeltBody("{ }")).toEqual([]);
  });

  it("para depois de 3 recusas seguidas e deixa o resto para a próxima execução", async () => {
    const { ctx, calls } = context(gdeltOnly("", 429));
    const result = await gdeltCollector.collect(ctx);
    expect(calls).toHaveLength(3);
    expect(result.status).toBe("failed");
    expect(result.metrics).toMatchObject({ stopped_by_rate_limit: true, queries_left_for_next_run: 21 });
  });

  it("marca saturação quando chega ao máximo de registros", async () => {
    const { ctx } = context(gdeltOnly(fixture("gdelt/normal.json")), { settings: settings({ "collectors.gdelt": { max_records: 5, max_queries_per_run: 1 } }) });
    expect((await gdeltCollector.collect(ctx)).metrics["saturated"]).toEqual(["pol-pt-gdelt"]);
  });

  it("lista as consultas aceitas que voltaram vazias, para não passarem por sucesso comum", async () => {
    const { ctx } = context(gdeltOnly("{}"), { settings: settings({ "collectors.gdelt": { max_queries_per_run: 2 } }) });
    const result = await gdeltCollector.collect(ctx);
    expect(result.status).toBe("succeeded");
    expect(result.metrics["empty"]).toEqual(["pol-pt-gdelt", "pol-en"]);
  });

  it("janela: primeira vez 6 h; depois lacuna + 15 min, entre 60 min e 24 h", () => {
    const s = settings()["collectors.gdelt"];
    expect(timespanMinutes(null, NOW, s)).toBe(360);
    expect(timespanMinutes(new Date(NOW - 10 * 60_000).toISOString(), NOW, s)).toBe(60);
    expect(timespanMinutes(new Date(NOW - 3 * 3_600_000).toISOString(), NOW, s)).toBe(195);
    expect(timespanMinutes(new Date(NOW - 5 * 86_400_000).toISOString(), NOW, s)).toBe(1440);
  });
});

describe("Google News", () => {
  it("lê a resposta real: tira o sufixo do veículo e guarda o link sem resolver", async () => {
    const { ctx, calls } = context((url) => ok(url, fixture("google-news/pt.xml")), { queries: new ConfigQueryProvider(config.keywords.filter((k) => k.id === "pol-pt")) });
    const result = await googleNewsCollector.collect(ctx);
    expect(calls[0]).toContain("when%3A6h");
    expect(calls[0]).toContain("ceid=BR%3Apt-419");
    expect(result.documents[0]).toMatchObject({
      title: "Lula entrega títulos de domínio a 17 comunidades quilombolas",
      url_kind: "redirect_unresolved",
      excerpt: null,
      source_hint: { source_id: null, domain: "agenciabrasil.ebc.com.br", name: "Agência Brasil", country: null },
    });
  });

  it("busca sem resultado é válida; item sem <source> é inválido", async () => {
    const one = { queries: new ConfigQueryProvider(config.keywords.filter((k) => k.id === "eco-en")) };
    expect((await googleNewsCollector.collect(context((url) => ok(url, fixture("google-news/empty.xml")), one).ctx)).documents).toEqual([]);
    const semSource = fixture("google-news/pt.xml").toString().replace(/<source [^>]*>[^<]*<\/source>/, "");
    const result = await googleNewsCollector.collect(context((url) => ok(url, semSource), one).ctx);
    expect(result.invalidByReason).toEqual({ missing_source: 1 });
    expect(result.documents).toHaveLength(2);
  });

  it("filtro de tempo pela lacuna, parâmetros de região e sufixo", () => {
    expect(whenFilter(null, NOW, 15, 6)).toBe("6h");
    expect(whenFilter(new Date(NOW - 30 * 60_000).toISOString(), NOW, 15, 6)).toBe("1h");
    expect(whenFilter(new Date(NOW - 50 * 60_000).toISOString(), NOW, 15, 6)).toBe("6h");
    expect(whenFilter(new Date(NOW - 20 * 3_600_000).toISOString(), NOW, 15, 6)).toBe("1d");
    expect(whenFilter(new Date(NOW - 3 * 86_400_000).toISOString(), NOW, 15, 6)).toBe("7d");
    expect(localeParams("en", "US")).toEqual({ hl: "en-US", gl: "US", ceid: "US:en" });
    expect(stripSourceSuffix("Título - G1", "G1")).toBe("Título");
    expect(stripSourceSuffix("Título - Outro", "G1")).toBe("Título - Outro");
  });
});
