/** Os quatro coletores da Fase 2. O id aparece nos dados, nos checkpoints e nas opções da linha de comando. */
export const COLLECTOR_IDS = ["gdelt", "googleNews", "rss", "officialSources"] as const;
export type CollectorId = (typeof COLLECTOR_IDS)[number];

/** Estado de um coletor dentro de uma execução. `skipped`: não rodou (desligado ou em espera). */
export const COLLECTOR_RUN_STATUSES = ["succeeded", "partial", "failed", "skipped"] as const;
export type CollectorRunStatus = (typeof COLLECTOR_RUN_STATUSES)[number];
