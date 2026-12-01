/**
 * Formatos da normalização (Fase 2, §7.1 e §8.6).
 *
 * `RawDocument` é o que um coletor entrega: textos ainda brutos (podem ter HTML
 * e entidades), data no formato da origem e uma dica de fonte. Coletores nunca
 * gravam nada: quem grava é o serviço de coleta.
 */

import { z } from "zod";
import { COLLECTOR_IDS } from "../core/collector-ids.js";
import { NewArticleSchema } from "../storage/records.js";

export const RawDocumentSchema = z.strictObject({
  collector: z.enum(COLLECTOR_IDS),
  /** "query:<id>" ou "source:<uuid>". */
  scope_key: z.string().min(1).max(100),
  query_key: z.string().max(100).nullable(),
  title: z.string().max(5000),
  url: z.string().max(4096),
  /** URL canônica informada pelo próprio feed, quando existe. */
  canonical_url: z.string().max(4096).nullable(),
  /** Link relativo é resolvido contra esta URL (a do feed). */
  base_url: z.string().max(4096).nullable(),
  url_kind: z.enum(["direct", "redirect_unresolved"]),
  raw_date: z.string().max(200).nullable(),
  raw_updated_date: z.string().max(200).nullable(),
  /** Como a data foi obtida: "source" (publicação) ou "collector_seen" (detecção, ex.: GDELT). */
  date_kind: z.enum(["source", "collector_seen"]),
  /** Só vem preenchido quando os termos da fonte permitem guardar trecho. */
  excerpt: z.string().max(20000).nullable(),
  language: z.string().max(40).nullable(),
  source_hint: z.strictObject({
    /** Fonte já conhecida (feeds): o artigo é dela, seja qual for o domínio do link. */
    source_id: z.string().nullable(),
    domain: z.string().max(300).nullable(),
    name: z.string().max(300).nullable(),
    /** País do veículo, código ISO 3166-1 alfa-2 (o coletor converte nomes). */
    country: z.string().max(100).nullable(),
  }),
});
export type RawDocument = z.infer<typeof RawDocumentSchema>;

/** Artigo normalizado e validado (§8.6). É o formato gravado, sem `source_id` e `first_run_id`, que o serviço completa. */
export const NormalizedArticleSchema = NewArticleSchema;
