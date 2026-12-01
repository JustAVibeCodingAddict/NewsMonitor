/**
 * Configuração da coleta (Fase 2): lê e valida os arquivos da pasta config/.
 *
 *   keywords.json         consultas para o GDELT e o Google News
 *   sources.json          fontes sementes (veículos e fontes oficiais)
 *   countries.json        nomes de países (pt/en) e código ISO 3166-1 alfa-2
 *   tracking-params.json  parâmetros de rastreamento removidos das URLs
 *
 * Os coletores nunca leem estes arquivos: tudo chega a eles pelo contexto.
 * Qualquer problema vira ConfigError, com a lista do que está errado.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { ConfigError, describeIssues } from "../core/errors.js";
import { normalizeDomain } from "../storage/layout.js";
import { SOURCE_TYPES } from "../storage/records.js";

export const TOPIC_CODES = ["POL", "ECO", "GEO", "CON", "TEC", "SOC", "SAU", "AMB", "DES", "CIE", "POS", "DIR"] as const;
export const QUERY_COLLECTORS = ["gdelt", "googleNews"] as const;
export const LANGUAGES = ["pt", "en"] as const;
/** Ajustes conhecidos para feeds com particularidades (docs/decisions.md, D-027). */
export const FEED_ADAPTERS = ["folha", "uol"] as const;
export const MAX_ACTIVE_QUERIES = 40;

const iso2 = z.string().regex(/^[A-Z]{2}$/, { message: "Use o código ISO 3166-1 alfa-2, em maiúsculas (ex.: BR)" });
const httpsUrl = z.url({ protocol: /^https?$/ }).max(2048);

const KeywordSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,59}$/),
  enabled: z.boolean(),
  collectors: z.array(z.enum(QUERY_COLLECTORS)).min(1),
  language: z.enum(LANGUAGES),
  topics: z.array(z.enum(TOPIC_CODES)).min(1),
  query: z
    .string()
    .trim()
    .min(3)
    .max(200)
    .refine((q) => !/\bwhen:/i.test(q), { message: "O filtro de tempo (when:) é colocado pelo coletor, não na configuração" })
    .refine((q) => !/\sOR\s/.test(q) || /\(.*\sOR\s.*\)/.test(q), { message: "Expressões com OR precisam ficar entre parênteses" }),
  region_hint: iso2.nullable(),
});

const SeedSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(200),
    domain: z.string().refine((d) => normalizeDomain(d) === d && !d.startsWith("www."), {
      message: "Domínio normalizado e sem www. (ex.: g1.globo.com)",
    }),
    base_url: httpsUrl,
    feed_url: httpsUrl,
    source_type: z.enum(SOURCE_TYPES),
    country: iso2,
    language: z.enum(LANGUAGES),
    is_primary_source: z.boolean(),
    adapter: z.enum(FEED_ADAPTERS).nullable(),
    /** Só true quando os termos da fonte permitem guardar um trecho (docs/sources.md). */
    excerpt_allowed: z.boolean(),
  })
  .refine((s) => s.source_type !== "official" || s.is_primary_source, {
    message: "Fonte oficial precisa de is_primary_source = true",
  });

const CountrySchema = z.strictObject({
  code: iso2,
  name_pt: z.string().min(1),
  name_en: z.string().min(1),
  aliases: z.array(z.string().min(1)).optional(),
});

const TrackingSchema = z.strictObject({
  exact: z.array(z.string().regex(/^[a-z0-9_.-]+$/)).min(1),
  prefixes: z.array(z.string().regex(/^[a-z0-9_.-]+$/)),
});

export type KeywordQuery = z.infer<typeof KeywordSchema>;
export type SeedSource = z.infer<typeof SeedSchema>;
export type Country = z.infer<typeof CountrySchema>;
export type TrackingParams = z.infer<typeof TrackingSchema>;

export interface CollectionConfig {
  keywords: KeywordQuery[];
  sources: SeedSource[];
  countries: Country[];
  trackingParams: TrackingParams;
}

function duplicates(values: string[]): string[] {
  return [...new Set(values.filter((v, i) => values.indexOf(v) !== i))];
}

/** Regras que envolvem a lista inteira (não dá para ver item por item). */
function crossCheck(config: CollectionConfig): string[] {
  const problems: string[] = [];
  for (const id of duplicates(config.keywords.map((k) => k.id))) problems.push(`keywords.json: id repetido "${id}"`);
  for (const d of duplicates(config.sources.map((s) => s.domain))) problems.push(`sources.json: domínio repetido "${d}"`);
  for (const c of duplicates(config.countries.map((c) => c.code))) problems.push(`countries.json: código repetido "${c}"`);

  const active = config.keywords.filter((k) => k.enabled);
  if (active.length > MAX_ACTIVE_QUERIES) problems.push(`keywords.json: ${active.length} consultas ativas (máximo ${MAX_ACTIVE_QUERIES})`);
  for (const topic of TOPIC_CODES) {
    for (const language of LANGUAGES) {
      if (!active.some((k) => k.language === language && k.topics.includes(topic))) {
        problems.push(`keywords.json: falta consulta ativa para ${topic} em ${language}`);
      }
    }
  }
  return problems;
}

function readJson(dir: string, file: string): unknown {
  try {
    return JSON.parse(readFileSync(join(dir, file), "utf8"));
  } catch (error) {
    throw new ConfigError(`Não foi possível ler config/${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function loadCollectionConfig(dir = "config"): CollectionConfig {
  const parts = {
    keywords: z.array(KeywordSchema).safeParse(readJson(dir, "keywords.json")),
    sources: z.array(SeedSchema).safeParse(readJson(dir, "sources.json")),
    countries: z.array(CountrySchema).safeParse(readJson(dir, "countries.json")),
    trackingParams: TrackingSchema.safeParse(readJson(dir, "tracking-params.json")),
  };
  const problems: string[] = [];
  for (const [name, result] of Object.entries(parts)) {
    if (!result.success) problems.push(`${name}: ${describeIssues(result.error)}`);
  }
  if (problems.length === 0) {
    problems.push(
      ...crossCheck({
        keywords: parts.keywords.data!,
        sources: parts.sources.data!,
        countries: parts.countries.data!,
        trackingParams: parts.trackingParams.data!,
      }),
    );
  }
  if (problems.length > 0) {
    throw new ConfigError(`Configuração da coleta inválida:\n- ${problems.join("\n- ")}`);
  }
  return {
    keywords: parts.keywords.data!,
    sources: parts.sources.data!,
    countries: parts.countries.data!,
    trackingParams: parts.trackingParams.data!,
  };
}
