import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError } from "../../src/core/errors.js";
import { LANGUAGES, TOPIC_CODES, loadCollectionConfig } from "../../src/services/collection-config.js";

/** Copia config/ para uma pasta temporária e aplica uma alteração num dos arquivos. */
function configWith(file: string, change: (data: any) => unknown): string {
  const dir = mkdtempSync(join(tmpdir(), "nm-config-"));
  cpSync("config", dir, { recursive: true });
  const data = JSON.parse(readFileSync(join(dir, file), "utf8"));
  writeFileSync(join(dir, file), JSON.stringify(change(data)));
  return dir;
}

function problems(dir: string): string {
  try {
    loadCollectionConfig(dir);
    return "";
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return (error as Error).message;
  }
}

describe("configuração da coleta (config/)", () => {
  const config = loadCollectionConfig();

  it("os arquivos do repositório são válidos", () => {
    expect(config.sources.length).toBeGreaterThanOrEqual(15);
    expect(config.countries.find((c) => c.code === "BR")?.name_en).toBe("Brazil");
    expect(config.trackingParams.prefixes).toContain("utm_");
  });

  it("tem ao menos 8 veículos (3 pt e 3 en) e 5 fontes oficiais", () => {
    const vehicles = config.sources.filter((s) => s.source_type !== "official");
    expect(vehicles.length).toBeGreaterThanOrEqual(8);
    expect(vehicles.filter((s) => s.language === "pt").length).toBeGreaterThanOrEqual(3);
    expect(vehicles.filter((s) => s.language === "en").length).toBeGreaterThanOrEqual(3);
    expect(config.sources.filter((s) => s.source_type === "official").length).toBeGreaterThanOrEqual(5);
  });

  it("tem consulta ativa para cada tema em pt e en, no máximo 40", () => {
    const active = config.keywords.filter((k) => k.enabled);
    expect(active.length).toBeLessThanOrEqual(40);
    for (const topic of TOPIC_CODES) {
      for (const language of LANGUAGES) {
        expect(active.some((k) => k.topics.includes(topic) && k.language === language), `${topic}/${language}`).toBe(true);
      }
    }
  });

  it("o GDELT só busca na tradução em inglês: consulta dele com letra acentuada é termo em português (D-034)", () => {
    for (const k of config.keywords.filter((q) => q.collectors.includes("gdelt"))) expect(k.query, k.id).toMatch(/^[\x20-\x7e]+$/);
  });

  it("recusa domínio repetido", () => {
    expect(problems(configWith("sources.json", (s) => [...s, s[0]]))).toContain("domínio repetido");
  });

  it("recusa domínio com www.", () => {
    expect(problems(configWith("sources.json", (s) => [{ ...s[0], domain: "www.g1.globo.com" }, ...s.slice(1)]))).toContain("sem www.");
  });

  it("recusa fonte oficial que não é fonte primária", () => {
    const dir = configWith("sources.json", (s) => s.map((x: any) => (x.source_type === "official" ? { ...x, is_primary_source: false } : x)));
    expect(problems(dir)).toContain("is_primary_source");
  });

  it("recusa adaptador desconhecido", () => {
    expect(problems(configWith("sources.json", (s) => [{ ...s[0], adapter: "inventado" }, ...s.slice(1)]))).toContain("adapter");
  });

  it("recusa when: na consulta, OR sem parênteses, consulta longa e id repetido", () => {
    expect(problems(configWith("keywords.json", (k) => [{ ...k[0], query: "brasil when:1h" }, ...k.slice(1)]))).toContain("when:");
    expect(problems(configWith("keywords.json", (k) => [{ ...k[0], query: "brasil OR brazil" }, ...k.slice(1)]))).toContain("parênteses");
    expect(problems(configWith("keywords.json", (k) => [{ ...k[0], query: "a".repeat(201) }, ...k.slice(1)]))).toContain("query");
    expect(problems(configWith("keywords.json", (k) => [...k, k[0]]))).toContain("id repetido");
  });

  it("recusa mais de 40 consultas ativas e tema sem consulta", () => {
    const many = (k: any[]) => [...k, ...Array.from({ length: 20 }, (_, i) => ({ ...k[0], id: `extra-${i}` }))];
    expect(problems(configWith("keywords.json", many))).toContain("máximo 40");
    expect(problems(configWith("keywords.json", (k) => k.filter((x: any) => !x.id.startsWith("pol-pt"))))).toContain("POL em pt");
  });

  it("explica quando um arquivo não existe", () => {
    expect(problems("pasta-que-nao-existe")).toContain("keywords.json");
  });
});
