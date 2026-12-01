/**
 * URL canônica (Fase 2, §8.1): esquema e host em minúsculas, sem porta padrão
 * nem fragmento, sem parâmetros de rastreamento e com os demais parâmetros em
 * ordem. A barra final e o "www." ficam como estão (podem mudar o destino).
 */

export interface TrackingParams {
  exact: readonly string[];
  prefixes: readonly string[];
}

const MAX_LENGTH = 2048;

/** URL canônica, ou `null` se não for http/https válida (links relativos usam `base`). */
export function canonicalizeUrl(raw: string, tracking: TrackingParams, base?: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim(), base);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username !== "" || url.password !== "") return null;
  url.hash = "";
  const exact = new Set(tracking.exact.map((p) => p.toLowerCase()));
  const kept = [...url.searchParams].filter(([name]) => {
    const lower = name.toLowerCase();
    return !exact.has(lower) && !tracking.prefixes.some((prefix) => lower.startsWith(prefix));
  });
  kept.sort(([a, va], [b, vb]) => (a < b ? -1 : a > b ? 1 : va < vb ? -1 : va > vb ? 1 : 0));
  url.search = kept.length === 0 ? "" : new URLSearchParams(kept).toString();
  const text = url.toString();
  return text.length > MAX_LENGTH ? null : text;
}

/** URL como veio (resolvida contra `base` se relativa), ou `null` se não for http/https. */
export function resolveUrl(raw: string, base?: string): string | null {
  try {
    const url = new URL(raw.trim(), base);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username !== "" || url.password !== "") return null;
    const text = url.toString();
    return text.length > 4096 ? null : text;
  } catch {
    return null;
  }
}
