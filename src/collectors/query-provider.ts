/**
 * De onde vêm as consultas do GDELT e do Google News (Fase 2, §7.6). Hoje vêm
 * do config/keywords.json; a Fase 3 vai somar consultas descobertas sem mudar
 * os coletores.
 */

import type { CollectorId } from "../core/collector-ids.js";

export interface QueryDefinition {
  id: string;
  enabled: boolean;
  collectors: readonly string[];
  language: string;
  topics: readonly string[];
  query: string;
  region_hint: string | null;
}

export interface QueryProvider {
  list(collector: CollectorId): QueryDefinition[];
}

export class ConfigQueryProvider implements QueryProvider {
  constructor(private readonly queries: readonly QueryDefinition[]) {}

  list(collector: CollectorId): QueryDefinition[] {
    return this.queries.filter((q) => q.enabled && q.collectors.includes(collector));
  }
}
