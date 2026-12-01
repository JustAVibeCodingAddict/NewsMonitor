/**
 * Ajustes para feeds com particularidades, escolhidos pelo campo
 * `metadata.adapter` da fonte (docs/decisions.md, D-027). Nenhum acessa a rede.
 */

import type { FeedItem } from "./feed-parser.js";

export type FeedAdapter = (item: FeedItem) => FeedItem;

export const FEED_ADAPTERS: Readonly<Record<string, FeedAdapter>> = {
  /** Folha: os links passam por redir.folha.com.br/...*<endereço real>. Recorta o endereço real. */
  folha: (item) => {
    const link = item.link ?? "";
    const star = link.lastIndexOf("*http");
    if (!/^https?:\/\/redir\.folha\.com\.br\//i.test(link) || star === -1) return item;
    return { ...item, link: link.slice(star + 1) };
  },
  /** UOL: o feed marca -0200, mas os horários são de Brasília (-0300). */
  uol: (item) => ({ ...item, date: item.date?.replace(/-0200$/, "-0300") ?? null }),
};

/** Nomes de ajuste que não existem (erro de configuração, conferido antes da coleta). */
export function unknownAdapters(names: readonly (string | null | undefined)[]): string[] {
  return [...new Set(names.filter((n): n is string => typeof n === "string" && !(n in FEED_ADAPTERS)))];
}
