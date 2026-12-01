import { describe, expect, it } from "vitest";
import { parseDate } from "../../src/normalization/date.js";
import { contentHash, sha256, urlHash } from "../../src/normalization/hash.js";
import { detectLanguage, guessLanguage, languageFromMetadata } from "../../src/normalization/language.js";
import { normalizeDocument, type NormalizeContext } from "../../src/normalization/normalize.js";
import { NormalizedArticleSchema, type RawDocument } from "../../src/normalization/schemas.js";
import { cleanText, cutAtWord, decodeEntities, normalizeForMatch, plainText, stripTags } from "../../src/normalization/text.js";
import { canonicalizeUrl } from "../../src/normalization/url.js";
import { loadCollectionConfig } from "../../src/services/collection-config.js";

const tracking = loadCollectionConfig().trackingParams;
const iso = (raw: string) => parseDate(raw)?.date.toISOString() ?? null;

describe("URL canônica", () => {
  it("minúsculas no esquema e no host, sem porta padrão e sem fragmento", () => {
    expect(canonicalizeUrl("HTTPS://G1.Globo.COM:443/Politica/Noticia.ghtml#topo", tracking)).toBe("https://g1.globo.com/Politica/Noticia.ghtml");
    expect(canonicalizeUrl("http://example.com:80/a", tracking)).toBe("http://example.com/a");
  });

  it("tira parâmetros de rastreamento e ordena os demais", () => {
    expect(canonicalizeUrl("https://x.com/a?utm_source=tw&b=2&fbclid=abc&a=1&UTM_Medium=x&gclid=1", tracking)).toBe("https://x.com/a?a=1&b=2");
    expect(canonicalizeUrl("https://x.com/a?utm_source=tw", tracking)).toBe("https://x.com/a");
  });

  it("mantém a barra final e o www.", () => {
    expect(canonicalizeUrl("https://www.bbc.com/portuguese/", tracking)).toBe("https://www.bbc.com/portuguese/");
    expect(canonicalizeUrl("https://www.bbc.com/portuguese", tracking)).toBe("https://www.bbc.com/portuguese");
  });

  it("resolve link relativo e recusa o que não é http/https", () => {
    expect(canonicalizeUrl("/noticias/1", tracking, "https://www.camara.leg.br/noticias/rss")).toBe("https://www.camara.leg.br/noticias/1");
    expect(canonicalizeUrl("javascript:alert(1)", tracking)).toBeNull();
    expect(canonicalizeUrl("ftp://x.com/a", tracking)).toBeNull();
    expect(canonicalizeUrl("https://u:p@x.com/", tracking)).toBeNull();
    expect(canonicalizeUrl(`https://x.com/${"a".repeat(2100)}`, tracking)).toBeNull();
  });
});

describe("datas", () => {
  it.each([
    ["Mon, 30 Nov 2026 19:15:00 -0300", "2026-11-30T22:15:00.000Z"],
    ["Mon, 30 Nov 2026 20:50:53 GMT", "2026-11-30T20:50:53.000Z"],
    ["Mon, 30 Nov 2026 23:01:42 -0000", "2026-11-30T23:01:42.000Z"],
    ["30 Nov 2026 20:00:00 -0300", "2026-11-30T23:00:00.000Z"],
    ["Seg, 30 Nov 2026 20:01:21 -0200", "2026-11-30T22:01:21.000Z"],
    ["Sat, 10 Oct 2026 07:49:45 Z", "2026-10-10T07:49:45.000Z"],
    ["Mon, 30 Nov 2026 18:00:48 -0500", "2026-11-30T23:00:48.000Z"],
    ["Tue, 1 Dec 26 10:00 EST", "2026-12-01T15:00:00.000Z"],
    ["2026-11-30T21:31:05Z", "2026-11-30T21:31:05.000Z"],
    ["2026-11-30T20:03:10-03:00", "2026-11-30T23:03:10.000Z"],
    ["2026-11-30T20:03:10.123+0100", "2026-11-30T19:03:10.123Z"],
    ["2026-11-30 20:03", "2026-11-30T20:03:00.000Z"],
    ["20261130T223000Z", "2026-11-30T22:30:00.000Z"],
  ])("%s", (raw, expected) => {
    expect(iso(raw)).toBe(expected);
  });

  it("data sem hora fica marcada", () => {
    expect(parseDate("2026-11-30")).toEqual({ date: new Date("2026-11-30T00:00:00.000Z"), dateOnly: true });
    expect(parseDate("30 Nov 2026")?.dateOnly).toBe(true);
  });

  it.each(["", "ontem", "2026-02-30", "31 Fev 2026 10:00 GMT", "Mon, 30 Nov 2026 25:00:00 GMT", "2026-11-30T10:00:00+99:00", "30 Nov 2026 10:00 XYZ", "20261130"])(
    "data inválida vira null: %s",
    (raw) => {
      expect(parseDate(raw)).toBeNull();
    },
  );
});

describe("texto", () => {
  it("decodifica entidades e remove marcações", () => {
    expect(decodeEntities("A &amp; B &#39;x&#39; &#x2014; &ccedil;&atilde;o &desconhecida;")).toBe("A & B 'x' — ção &desconhecida;");
    expect(stripTags('<p>Oi <a href="x">link</a></p><script>alert(1)</script>')).not.toContain("alert");
    expect(plainText("&lt;b&gt;Negrito&lt;/b&gt; e <i>itálico</i>&nbsp;fim")).toBe("<b>Negrito</b> e itálico fim");
  });

  it("NFC, sem caracteres de controle, espaços juntados", () => {
    expect(cleanText("  a\u0000b\tc\n\nd  e​ ")).toBe("a b c d e");
    expect(cleanText("café")).toBe("café");
  });

  it("corta em limite de palavra e normaliza para comparação", () => {
    expect(cutAtWord("uma frase com várias palavras", 12)).toBe("uma frase");
    expect(cutAtWord("curta", 500)).toBe("curta");
    expect(normalizeForMatch("Ação: “Câmara” aprova — PEC!")).toBe("acao camara aprova pec");
  });
});

describe("idioma", () => {
  it("metadado primeiro", () => {
    expect(languageFromMetadata("pt-BR")).toBe("pt");
    expect(languageFromMetadata("en_US")).toBe("en");
    expect(languageFromMetadata("Portuguese")).toBe("pt");
    expect(languageFromMetadata("Klingon")).toBeNull();
    expect(detectLanguage("en", "texto em português do Brasil")).toEqual({ language: "en", basis: "metadata" });
  });

  it("heurística exige palavras suficientes e margem", () => {
    expect(guessLanguage("Lula entrega títulos de domínio a comunidades e diz que o governo vai ampliar")).toEqual({ language: "pt", basis: "heuristic" });
    expect(guessLanguage("The president says the plan will be ready after the summit")).toEqual({ language: "en", basis: "heuristic" });
    expect(guessLanguage("Bolsonaro")).toEqual({ language: null, basis: "unknown" });
    expect(guessLanguage("Brasil Brazil Copa Mundo Seleção")).toEqual({ language: null, basis: "unknown" });
  });
});

describe("hashes", () => {
  it("url_hash e content_hash são SHA-256", () => {
    expect(urlHash("https://x.com/a")).toBe(sha256("https://x.com/a"));
    expect(urlHash("https://x.com/a")).toMatch(/^[0-9a-f]{64}$/);
    expect(contentHash("titulo", "trecho")).toBe(sha256("titulo\ntrecho"));
    expect(contentHash("titulo", null)).toBe(sha256("titulo\n"));
  });
});

describe("normalizeDocument", () => {
  const ctx: NormalizeContext = { now: Date.parse("2026-12-01T12:00:00Z"), trackingParams: tracking, maxItemAgeDays: 7, maxFutureSkewHours: 24 };
  const raw = (overrides: Partial<RawDocument> = {}): RawDocument => ({
    collector: "rss",
    scope_key: "source:11111111-1111-4111-8111-111111111111",
    query_key: null,
    title: "  Câmara aprova &amp; envia ao Senado  ",
    url: "https://www.camara.leg.br/noticias/1?utm_source=rss",
    canonical_url: null,
    base_url: "https://www.camara.leg.br/noticias/rss/ultimas-noticias",
    url_kind: "direct",
    raw_date: "Tue, 01 Dec 2026 10:00:00 GMT",
    raw_updated_date: null,
    date_kind: "source",
    excerpt: "<p>O texto segue para o Senado.</p>",
    language: "pt-BR",
    source_hint: { source_id: null, domain: "camara.leg.br", name: "Câmara", country: "BR" },
    ...overrides,
  });

  it("gera um artigo válido", () => {
    const result = normalizeDocument(raw(), ctx);
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.article).toMatchObject({
      title: "Câmara aprova & envia ao Senado",
      title_normalized: "camara aprova envia ao senado",
      canonical_url: "https://www.camara.leg.br/noticias/1",
      original_url: "https://www.camara.leg.br/noticias/1?utm_source=rss",
      published_at: "2026-12-01T10:00:00.000Z",
      published_at_basis: "source",
      language: "pt",
      language_basis: "metadata",
      publisher_country: "BR",
      excerpt: "O texto segue para o Senado.",
    });
    const full = { ...result.article, source_id: "11111111-1111-4111-8111-111111111111", first_run_id: null };
    expect(NormalizedArticleSchema.safeParse(full).success).toBe(true);
  });

  it("data de detecção, data sem hora, sem data, data futura e item velho", () => {
    const seen = normalizeDocument(raw({ raw_date: "20261201T100000Z", date_kind: "collector_seen" }), ctx);
    expect(seen.kind === "ok" && seen.article.published_at_basis).toBe("collector_seen");
    const dateOnly = normalizeDocument(raw({ raw_date: "2026-12-01" }), ctx);
    expect(dateOnly.kind === "ok" && dateOnly.article.published_at_basis).toBe("source_date_only");
    const none = normalizeDocument(raw({ raw_date: null }), ctx);
    expect(none.kind === "ok" && [none.article.published_at, none.article.published_at_basis]).toEqual([null, "unknown"]);
    const future = normalizeDocument(raw({ raw_date: "Fri, 04 Dec 2026 10:00:00 GMT" }), ctx);
    expect(future.kind === "ok" && [future.article.published_at, future.futureDate]).toEqual([null, true]);
    expect(normalizeDocument(raw({ raw_date: "Mon, 23 Nov 2026 10:00:00 GMT" }), ctx)).toEqual({ kind: "out_of_window" });
  });

  it("descarta sem título ou com URL inválida; resolve link relativo", () => {
    expect(normalizeDocument(raw({ title: " <b> </b> " }), ctx)).toEqual({ kind: "invalid", reason: "missing_title" });
    expect(normalizeDocument(raw({ url: "javascript:alert(1)" }), ctx)).toEqual({ kind: "invalid", reason: "invalid_url" });
    const relative = normalizeDocument(raw({ url: "/noticias/2" }), ctx);
    expect(relative.kind === "ok" && relative.article.canonical_url).toBe("https://www.camara.leg.br/noticias/2");
  });

  it("usa a URL canônica do feed quando existe e não guarda trecho vazio", () => {
    const result = normalizeDocument(raw({ canonical_url: "https://www.camara.leg.br/noticias/1-canonica", excerpt: null }), ctx);
    expect(result.kind === "ok" && [result.article.canonical_url, result.article.excerpt]).toEqual(["https://www.camara.leg.br/noticias/1-canonica", null]);
  });

  it("mesmos dados, mesmos hashes (idempotência)", () => {
    const a = normalizeDocument(raw(), ctx);
    const b = normalizeDocument(raw({ url: "https://www.camara.leg.br/noticias/1?utm_campaign=x#a" }), ctx);
    expect(a.kind === "ok" && b.kind === "ok" && a.article.url_hash === b.article.url_hash && a.article.content_hash === b.article.content_hash).toBe(true);
  });
});
